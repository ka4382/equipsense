using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using System.Collections.ObjectModel;
using System.Net.Http;

namespace EquipSense.Desktop.ViewModels;

public sealed record Selection(string? Id, string Label);
public sealed record Distribution(string Label, int Count, int Total, string Color)
{
    public double Percent => Total == 0 ? 0 : Count * 100d / Total;
}

public sealed record TrendMetric(string Name, string Unit, Func<Prediction, double> Read)
{
    public string AxisLabel => $"{Name} ({Unit})";
}

public sealed record TrendSeries(TrendMetric Metric, DateTime[] Times, double[] Values)
{
    public string Range => Values.Length == 0 ? "No readings in this range"
        : $"{Values.Length} readings  ·  {Values.Min():0.##} – {Values.Max():0.##} {Metric.Unit}";

    public static TrendSeries Create(TrendMetric metric, IEnumerable<Prediction> data)
    {
        var ordered = data.OrderBy(p => p.RecordedAt).ToArray();
        return new(metric, ordered.Select(p => p.RecordedAt.UtcDateTime).ToArray(),
            ordered.Select(metric.Read).ToArray());
    }
}

public abstract partial class FilteredPage(Workspace workspace, string title, string subtitle, string glyph)
    : PageViewModel(workspace, title, subtitle, glyph)
{
    [ObservableProperty] public partial Selection[] Options { get; private set; } = [];
    [ObservableProperty] public partial Selection? Selection { get; set; }
    [ObservableProperty] public partial DateTime? FromDate { get; set; }
    [ObservableProperty] public partial DateTime? ToDate { get; set; }

    protected async Task<Equipment[]> UpdateFiltersAsync(CancellationToken token)
    {
        CheckDates(FromDate, ToDate);
        var id = Selection?.Id;
        var machines = await GetEquipmentAsync(token, activeOnly: false);
        Options = [new(null, "All equipment"), .. machines.Select(m => new Selection(m.Id, m.Label))];
        Selection = Options.FirstOrDefault(o => o.Id == id) ?? Options[0];
        return machines;
    }

    protected string Filter(string path, params (string Key, object? Value)[] extra)
        => Query(path, [("equipment_id", Selection?.Id), ("from_date", FromDate), ("to_date", ToDate), .. extra]);

    [RelayCommand]
    private Task ResetFiltersAsync()
    {
        Selection = Options.FirstOrDefault();
        FromDate = ToDate = null;
        ClearAdditionalFilters();
        return RefreshAsync();
    }

    public virtual bool CanFilterStatus => false;
    [ObservableProperty] public partial string Status { get; set; } = "All statuses";
    public string[] Statuses { get; } = ["All statuses", "active", "offline", "archived"];
    protected virtual void ClearAdditionalFilters() => Status = Statuses[0];
}

public sealed partial class OverviewViewModel(Workspace workspace) : FilteredPage(workspace,
    "Overview", "Equipment condition and maintenance workload.", "\uE80F")
{
    [ObservableProperty] public partial Summary? Summary { get; private set; }
    [ObservableProperty] public partial TrendMetric Metric { get; set; } = AllMetrics[0];
    [ObservableProperty] public partial TrendSeries? Trend { get; private set; }
    [ObservableProperty] public partial string? ChartMachine { get; private set; }
    [ObservableProperty] public partial Distribution[] RiskBands { get; private set; } = [];
    public override bool CanFilterStatus => true;
    public TrendMetric[] Metrics => AllMetrics;
    private static TrendMetric[] AllMetrics { get; } = [
        new("Process temperature", "K", p => p.ProcessTemp),
        new("Air temperature", "K", p => p.AirTemp),
        new("Rotational speed", "rpm", p => p.Rpm),
        new("Tool wear", "min", p => p.ToolWear),
        new("Torque", "Nm", p => p.Torque)
    ];
    public ObservableCollection<Alert> Alerts { get; } = [];
    public ObservableCollection<Equipment> Attention { get; } = [];
    private Prediction[] _measurements = [];

    partial void OnMetricChanged(TrendMetric value) => Trend = TrendSeries.Create(value, _measurements);


    protected override async Task LoadAsync(CancellationToken token)
    {
        var machines = await UpdateFiltersAsync(token);
        var status = Status == Statuses[0] ? null : Status;
        var summary = await Api.GetAsync<Summary>(Filter("dashboard/summary", ("status", status)), token);
        var trends = await Api.GetAsync<Prediction[]>(Filter("dashboard/trends", ("status", status)), token);
        var alerts = await Api.GetAsync<Page<Alert>>(Filter("alerts"), token);
        token.ThrowIfCancellationRequested();
        Summary = summary;
        RiskBands = [
            new("Normal", summary.Normal, summary.Total, "#008474"),
            new("Review", summary.Review, summary.Total, "#C37115"),
            new("Elevated", summary.Elevated, summary.Total, "#C23A30"),
            new("Unrated", summary.Unrated, summary.Total, "#8297AD")
        ];
        var included = machines.Where(m => (status is null || m.Status == status)
            && (Selection?.Id is null || m.Id == Selection.Id)).ToDictionary(m => m.Id);
        Replace(Alerts, alerts.Items.Where(a => included.ContainsKey(a.EquipmentId)).Take(8));
        Replace(Attention, included.Values.Where(m => m.Risk is "Review" or "Elevated")
            .OrderByDescending(m => m.Score).Take(8));
        // Never connect readings from different machines in one line.
        ChartMachine = Selection?.Id ?? trends.LastOrDefault()?.EquipmentId;
        _measurements = trends.Where(p => p.EquipmentId == ChartMachine).ToArray();
        Trend = TrendSeries.Create(Metric, _measurements);
    }

    [RelayCommand]
    public Task AcknowledgeAsync(Alert alert) => RunAsync(async token =>
    {
        if (alert.Acknowledged || !User.CanOperate) return;
        await Api.SendAsync<Alert>(HttpMethod.Patch, $"alerts/{alert.Id}", new { acknowledged = true }, token);
        await LoadAsync(token);
        Notice = $"Acknowledged alert {alert.Id}.";
    });
}
