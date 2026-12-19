using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using System.Collections.ObjectModel;
using System.Net.Http;

namespace EquipSense.Desktop.ViewModels;

public sealed partial class MaintenanceViewModel(Workspace workspace) : PageViewModel(workspace,
    "Maintenance", "Review suggestions, plan work and track each approved order.", "\uE90F")
{
    private const int PageSize = 50;
    private int _offset;
    private int? _preferred;
    public string[] Statuses { get; } = ["All statuses", "Open", "Scheduled", "In Progress", "Completed", "Cancelled"];
    public string[] Categories { get; } = ["Preventive", "Corrective", "Inspection", "Repair", "Overhaul"];
    public string[] Priorities { get; } = ["Low", "Medium", "High", "Critical"];
    public string[] PriorityFilters { get; } = ["All priorities", "Low", "Medium", "High", "Critical"];
    public ObservableCollection<WorkOrder> Orders { get; } = [];
    public ObservableCollection<Suggestion> Suggestions { get; } = [];
    [ObservableProperty] public partial Equipment[] Machines { get; private set; } = [];
    [ObservableProperty] public partial Equipment? Machine { get; set; }
    [ObservableProperty] public partial string StatusFilter { get; set; } = "All statuses";
    [ObservableProperty] public partial string PriorityFilter { get; set; } = "All priorities";
    [ObservableProperty] public partial string Technician { get; set; } = "";
    [ObservableProperty] public partial string Category { get; set; } = "Inspection";
    [ObservableProperty] public partial string Description { get; set; } = "";
    [ObservableProperty] public partial string Notes { get; set; } = "";
    [ObservableProperty] public partial string Priority { get; set; } = "Medium";
    [ObservableProperty] public partial DateTime? Due { get; set; } = DateTime.UtcNow.Date.AddDays(1);
    [ObservableProperty] public partial string CancelReason { get; set; } = "";
    [ObservableProperty] public partial bool HasNext { get; private set; }
    [ObservableProperty] public partial bool HasPrevious { get; private set; }
    [ObservableProperty] public partial string Range { get; private set; } = "";
    [ObservableProperty] public partial WorkOrder? Selected { get; set; }
    [ObservableProperty, NotifyPropertyChangedFor(nameof(NextStatus), nameof(CanAdvance))]
    public partial WorkOrder? Details { get; private set; }
    [ObservableProperty] public partial Suggestion? Draft { get; private set; }

    // These are the next button captions. The API enforces the transition and the user's role.
    public string? NextStatus => Details?.Status switch
    {
        "Open" => "Scheduled",
        "Scheduled" => "In Progress",
        "In Progress" => "Completed",
        _ => null
    };

    public bool CanAdvance => User.CanOperate && NextStatus is not null;

    partial void OnSelectedChanged(WorkOrder? value)
    {
        if (!Busy && value is not null) _ = RunAsync(DetailsAsync);
    }

    protected override async Task LoadAsync(CancellationToken token)
    {
        var machine = Draft?.EquipmentId ?? Machine?.Id ?? Workspace.EquipmentId;
        Machines = await GetEquipmentAsync(token, activeOnly: false);
        Machine = Machines.FirstOrDefault(m => m.Id == machine && m.Status != "archived")
            ?? Machines.FirstOrDefault(m => m.Status != "archived");
        if (User.CanOperate)
        {
            var suggestions = await Api.GetAsync<Page<Suggestion>>("suggestions?limit=500", token);
            Replace(Suggestions, suggestions.Items);
            if (Draft is not null && !Suggestions.Any(s => s.Id == Draft.Id)) ClearDraft();
        }
        await LoadOrdersAsync(token);
    }

    private async Task LoadOrdersAsync(CancellationToken token)
    {
        var rows = await Api.GetAsync<Page<WorkOrder>>(Query("maintenance",
            ("status", StatusFilter == Statuses[0] ? null : StatusFilter),
            ("priority", PriorityFilter == PriorityFilters[0] ? null : PriorityFilter),
            ("limit", PageSize), ("offset", _offset)), token);
        token.ThrowIfCancellationRequested();
        if (rows.Items.Length == 0 && _offset > 0)
        {
            _offset = 0;
            await LoadOrdersAsync(token);
            return;
        }
        var keep = _preferred ?? Selected?.Id;
        _preferred = null;
        Replace(Orders, rows.Items);
        Range = rows.Total == 0 ? "No orders" : $"{_offset + 1} – {_offset + rows.Items.Length} of {rows.Total}";
        HasPrevious = _offset > 0;
        HasNext = _offset + rows.Items.Length < rows.Total;
        Selected = Orders.FirstOrDefault(x => x.Id == keep) ?? Orders.FirstOrDefault();
        await DetailsAsync(token);
    }

    private async Task DetailsAsync(CancellationToken token)
    {
        CancelReason = "";
        Details = null;
        if (Selected is { } order)
            Details = await Api.GetAsync<WorkOrder>($"maintenance/{order.Id}", token);
    }

    [RelayCommand]
    public Task NavigateAsync(string direction) => RunAsync(token =>
    {
        if (direction == "next" && HasNext) _offset += PageSize;
        else if (direction == "back" && HasPrevious) _offset -= PageSize;
        else _offset = 0;
        return LoadOrdersAsync(token);
    });

    private bool CanOperate() => User.CanOperate;

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public void UseSuggestion(Suggestion item)
    {
        Draft = item;
        Machine = Machines.FirstOrDefault(m => m.Id == item.EquipmentId);
        Category = item.Category;
        Description = item.Description;
        Due = item.DueDate.ToDateTime(TimeOnly.MinValue);
        Notice = $"Review suggestion {item.Id}, set an owner and due date, then create the order.";
    }

    [RelayCommand]
    private void ClearDraft()
    {
        Draft = null;
        Description = Notes = Technician = "";
        Priority = "Medium";
        Category = "Inspection";
        Due = DateTime.UtcNow.Date.AddDays(1);
        Notice = null;
    }

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public Task CreateAsync() => RunAsync(async token =>
    {
        if (Machine is null or { Status: "archived" }) throw new ArgumentException("Select a non-archived machine.");
        if (Draft is not null && Draft.EquipmentId != Machine.Id)
            throw new ArgumentException("A suggestion belongs to its original machine. Clear the form first.");
        if (string.IsNullOrWhiteSpace(Description) || string.IsNullOrWhiteSpace(Technician) || Due is null)
            throw new ArgumentException("Provide a description, technician and due date.");
        if (!Workspace.Dialogs.Confirm($"Create a {Category.ToLowerInvariant()} order for {Machine.Id}, due {Due:dd MMM yyyy}?")) return;
        var result = await Api.SendAsync<WorkOrder>(HttpMethod.Post, "maintenance", new
        {
            equipment_id = Machine.Id, category = Category, priority = Priority,
            description = Description.Trim(), technician = Technician.Trim(), notes = Notes.Trim(),
            due_date = DateOnly.FromDateTime(Due.Value), suggestion_id = Draft?.Id, prediction_id = Draft?.PredictionId
        }, token);
        _preferred = result.Id;
        _offset = 0;
        StatusFilter = Statuses[0];
        PriorityFilter = PriorityFilters[0];
        ClearDraft();
        await LoadAsync(token);
        Notice = $"{result.Reference} saved for {result.EquipmentId}.";
    });

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public Task TransitionAsync(string action) => RunAsync(async token =>
    {
        if (!CanAdvance || Details is null) return;
        var cancel = action == "cancel";
        var status = cancel ? "Cancelled" : NextStatus;
        if (cancel && string.IsNullOrWhiteSpace(CancelReason))
            throw new ArgumentException("Add a reason before cancelling this order.");
        if (!Workspace.Dialogs.Confirm($"Change {Details.Reference} to {status}?")) return;
        var result = await Api.SendAsync<WorkOrder>(HttpMethod.Patch, $"maintenance/{Details.Id}",
            new { status, reason = cancel ? CancelReason.Trim() : null }, token);
        _preferred = result.Id;
        await LoadAsync(token);
        Notice = $"{result.Reference} is now {result.Status}.";
    });
}
