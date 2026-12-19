using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using System.Collections.ObjectModel;
using System.Globalization;
using System.Net.Http;
using System.Text.RegularExpressions;

namespace EquipSense.Desktop.ViewModels;

public sealed partial class EquipmentViewModel(Workspace workspace) : PageViewModel(workspace,
    "Equipment", "Browse the fleet, inspect machine history and manage inventory.", "\uE7F4")
{
    private const int PageSize = 25;
    private int _offset;
    [ObservableProperty] public partial string Search { get; set; } = "";
    [ObservableProperty] public partial string StatusFilter { get; set; } = "All statuses";
    [ObservableProperty] public partial Equipment? Selected { get; set; }
    [ObservableProperty] public partial string Range { get; private set; } = "";
    [ObservableProperty] public partial bool HasPrevious { get; private set; }
    [ObservableProperty] public partial bool HasNext { get; private set; }
    [ObservableProperty, NotifyPropertyChangedFor(nameof(CanEdit), nameof(CanArchive))]
    public partial bool Creating { get; private set; }
    [ObservableProperty] public partial string Identifier { get; set; } = "";
    [ObservableProperty] public partial string Name { get; set; } = "";
    [ObservableProperty] public partial string Model { get; set; } = "";
    [ObservableProperty] public partial string Location { get; set; } = "";
    [ObservableProperty] public partial string ProductType { get; set; } = "L";
    [ObservableProperty] public partial string Status { get; set; } = "active";
    [ObservableProperty] public partial DateTime? Commissioned { get; set; }
    [ObservableProperty] public partial DateTime? Inspected { get; set; }
    [ObservableProperty] public partial string Interval { get; set; } = "90";
    [ObservableProperty] public partial string Notes { get; set; } = "";
    public bool CanEdit => User.IsAdmin && (Creating || CanArchive);
    public bool CanArchive => User.IsAdmin && Selected is { Status: not "archived" } && !Creating;
    public string[] Filters { get; } = ["All statuses", "active", "offline", "archived"];
    public string[] States => Selected?.Status == "archived" ? ["archived"] : ["active", "offline"];
    public string[] ProductTypes { get; } = ["L", "M", "H"];
    public ObservableCollection<Equipment> Machines { get; } = [];
    public ObservableCollection<Prediction> Readings { get; } = [];
    public ObservableCollection<WorkOrder> Orders { get; } = [];

    partial void OnSelectedChanged(Equipment? value)
    {
        if (value is null) return;
        Populate(value);
        if (!Busy) _ = RunAsync(HistoryAsync);
    }

    private void Populate(Equipment? value)
    {
        Creating = value is null && User.IsAdmin;
        if (value is not null) Workspace.EquipmentId = value.Id;
        Identifier = value?.Id ?? "";
        Name = value?.Name ?? "";
        Model = value?.Model ?? "";
        Location = value?.Location ?? "";
        ProductType = value?.ProductType ?? "L";
        OnPropertyChanged(nameof(States));
        Status = value?.Status ?? "active";
        Commissioned = value?.CommissionedOn.ToDateTime(TimeOnly.MinValue) ?? DateTime.Today;
        Inspected = value?.LastInspection?.ToDateTime(TimeOnly.MinValue);
        Interval = (value?.IntervalDays ?? 90).ToString(CultureInfo.InvariantCulture);
        Notes = value?.Notes ?? "";
        Readings.Clear();
        Orders.Clear();
        OnPropertyChanged(nameof(CanEdit));
        OnPropertyChanged(nameof(CanArchive));
    }

    [RelayCommand]
    private Task FindAsync() { _offset = 0; return RefreshAsync(); }

    [RelayCommand]
    private Task ChangePageAsync(string direction)
    {
        if (direction == "next" && HasNext) _offset += PageSize;
        if (direction == "back" && HasPrevious) _offset -= PageSize;
        return RefreshAsync();
    }

    protected override async Task LoadAsync(CancellationToken token)
    {
        var fleet = await Api.GetAsync<Page<Equipment>>(Query("equipment", ("q", Search.Trim()),
            ("status", StatusFilter == Filters[0] ? null : StatusFilter), ("offset", _offset), ("limit", PageSize)), token);
        token.ThrowIfCancellationRequested();
        if (fleet.Items.Length == 0 && _offset > 0)
        {
            _offset = 0;
            await LoadAsync(token);
            return;
        }
        Replace(Machines, fleet.Items);
        Selected = Machines.FirstOrDefault(m => m.Id == Workspace.EquipmentId) ?? Machines.FirstOrDefault();
        Populate(Selected);
        Range = fleet.Total == 0 ? "No matches" : $"{_offset + 1} – {_offset + Machines.Count} of {fleet.Total}";
        HasPrevious = _offset > 0;
        HasNext = _offset + Machines.Count < fleet.Total;
        await HistoryAsync(token);
    }

    private async Task HistoryAsync(CancellationToken token)
    {
        if (Selected is null) return;
        var id = Selected.Id;
        var predictions = await Api.GetAsync<Page<Prediction>>(Query("predictions", ("equipment_id", id), ("limit", 50)), token);
        var work = await Api.GetAsync<Page<WorkOrder>>(Query("maintenance", ("equipment_id", id), ("limit", 50)), token);
        token.ThrowIfCancellationRequested();
        Replace(Readings, predictions.Items);
        Replace(Orders, work.Items);
    }

    private bool IsAdmin() => User.IsAdmin;

    [RelayCommand(CanExecute = nameof(IsAdmin))]
    private void Add()
    {
        Selected = null;
        Populate(null);
        Notice = "Enter details for a new machine. Refresh to cancel.";
    }

    [RelayCommand(CanExecute = nameof(IsAdmin))]
    public Task SaveAsync() => RunAsync(async token =>
    {
        if (!CanEdit) throw new ArgumentException("Select an editable machine or choose Register.");
        if (Identifier.Trim().Equals("new", StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException("The identifier new is reserved. Choose a different ID.");
        if (!Regex.IsMatch(Identifier.Trim(), "^[A-Za-z0-9_-]{1,40}$"))
            throw new ArgumentException("Enter an ID with 1–40 letters, digits, hyphens or underscores.");
        if (new[] { Name, Model, Location }.Any(string.IsNullOrWhiteSpace))
            throw new ArgumentException("Name, model and location are required.");
        if (Commissioned is not { } date || Inspected < date)
            throw new ArgumentException("Set a commissioning date no later than the inspection.");
        if (!int.TryParse(Interval, out var days) || days <= 0)
            throw new ArgumentException("Interval must be a positive number of days.");

        var saved = await Api.SendAsync<Equipment>(Creating ? HttpMethod.Post : HttpMethod.Put,
            Creating ? "equipment" : $"equipment/{Selected!.Id}",
            new
            {
                id = Identifier.Trim(), name = Name.Trim(), model = Model.Trim(), location = Location.Trim(),
                product_type = ProductType, commissioned_on = DateOnly.FromDateTime(date),
                last_inspection = Inspected is DateTime inspected ? DateOnly.FromDateTime(inspected) : (DateOnly?)null,
                interval_days = days, notes = Notes.Trim(), status = Status
            }, token);
        Workspace.EquipmentId = saved.Id;
        Search = saved.Id;
        StatusFilter = Filters[0];
        _offset = 0;
        await LoadAsync(token);
        Notice = $"{saved.Id} saved.";
    });

    [RelayCommand(CanExecute = nameof(IsAdmin))]
    public Task ArchiveAsync() => RunAsync(async token =>
    {
        if (!CanArchive || !Workspace.Dialogs.Confirm($"Archive {Selected!.Name}? It will no longer accept readings.")) return;
        var result = await Api.SendAsync<Equipment>(HttpMethod.Patch, $"equipment/{Selected.Id}/archive", new { }, token);
        await LoadAsync(token);
        Notice = $"{result.Id} archived. Its history remains available.";
    });
}
