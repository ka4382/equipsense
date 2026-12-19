using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using System.Collections.ObjectModel;
using System.Net.Http;

namespace EquipSense.Desktop.ViewModels;

public sealed record ReportOption(string Id, string Label, string Description, bool Filterable);

public sealed partial class ReportsViewModel(Workspace workspace) : FilteredPage(workspace,
    "Alerts & reports", "Review full alert history and export filtered CSV reports.", "\uE9F9")
{
    private const int PageSize = 25;
    private int _offset;
    public string[] AckFilters { get; } = ["All alerts", "Active only", "Acknowledged"];
    public ReportOption[] ReportTypes { get; } = [
        new("equipment", "Equipment inventory", "Assets, commissioning dates, risk state and due dates.", true),
        new("readings", "Sensor readings", "Historical air/process temp, speed, torque and wear.", true),
        new("predictions", "Prediction history", "Saved scores, thresholds, risk bands and contributors.", true),
        new("maintenance", "Work orders", "Maintenance tasks, assignments, status and completion.", true),
        new("performance", "Maintenance summary", "Aggregated completion counts and mean hours to close.", true),
        new("alerts", "Alert history", "Raised threshold alerts and acknowledgement timestamps.", true),
        new("model", "Model evaluation", "Held-out UCI AI4I 2020 metrics and confusion matrix.", false)
    ];
    [ObservableProperty] public partial string AckFilter { get; set; } = "All alerts";
    [ObservableProperty] public partial ReportOption Report { get; set; } = null!;
    [ObservableProperty] public partial string Range { get; private set; } = "";
    [ObservableProperty] public partial bool HasPrevious { get; private set; }
    [ObservableProperty] public partial bool HasNext { get; private set; }
    public ObservableCollection<Alert> Alerts { get; } = [];

    protected override async Task LoadAsync(CancellationToken token)
    {
        Report ??= ReportTypes[0];
        await UpdateFiltersAsync(token);
        bool? ack = AckFilter switch { "Active only" => false, "Acknowledged" => true, _ => null };
        var page = await Api.GetAsync<Page<Alert>>(Filter("alerts",
            ("acknowledged", ack), ("limit", PageSize), ("offset", _offset)), token);
        token.ThrowIfCancellationRequested();
        if (page.Items.Length == 0 && _offset > 0)
        {
            _offset = 0;
            await LoadAsync(token);
            return;
        }
        Replace(Alerts, page.Items);
        Range = page.Total == 0 ? "No alerts" : $"{_offset + 1} – {_offset + Alerts.Count} of {page.Total}";
        HasPrevious = _offset > 0;
        HasNext = _offset + Alerts.Count < page.Total;
    }

    protected override void ClearAdditionalFilters()
    {
        AckFilter = AckFilters[0];
        _offset = 0;
    }

    [RelayCommand]
    public Task NavigateAsync(string direction) => RunAsync(token =>
    {
        if (direction == "next" && HasNext) _offset += PageSize;
        else if (direction == "back" && HasPrevious) _offset -= PageSize;
        else _offset = 0;
        return LoadAsync(token);
    });

    [RelayCommand]
    public Task AcknowledgeAsync(Alert alert) => RunAsync(async token =>
    {
        if (alert.Acknowledged || !User.CanOperate) return;
        await Api.SendAsync<Alert>(HttpMethod.Patch, $"alerts/{alert.Id}", new { acknowledged = true }, token);
        await LoadAsync(token);
        Notice = $"Acknowledged alert #{alert.Id}.";
    });

    [RelayCommand]
    public Task ExportAsync() => RunAsync(async token =>
    {
        Report ??= ReportTypes[0];
        CheckDates(FromDate, ToDate);
        var proposed = $"equipsense-{Report.Id}-{DateTime.UtcNow:yyyy-MM-dd}.csv";
        var target = Workspace.Dialogs.ChooseExport(proposed);
        if (target is null) return;
        var route = Report.Filterable
            ? Filter($"reports/{Report.Id}/export")
            : $"reports/{Report.Id}/export";
        await Api.ExportAsync(route, target, token);
        Notice = $"Exported {Report.Label} to {target}.";
    });
}
