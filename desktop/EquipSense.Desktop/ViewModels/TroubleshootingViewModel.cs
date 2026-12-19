using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using System.Collections.ObjectModel;
using System.Net.Http;

namespace EquipSense.Desktop.ViewModels;

public sealed partial class TroubleshootingViewModel(Workspace workspace) : MachinePage(workspace,
    "Troubleshooting", "Run explainable rule-based checks independently of the ML score.", "\uE9D5")
{
    private const int PageSize = 20;
    private int _offset;
    [ObservableProperty] public partial Diagnosis? Selected { get; set; }
    [ObservableProperty] public partial string Range { get; private set; } = "";
    [ObservableProperty] public partial bool HasPrevious { get; private set; }
    [ObservableProperty] public partial bool HasNext { get; private set; }
    public ObservableCollection<Diagnosis> History { get; } = [];
    public ObservableCollection<Finding> Findings { get; } = [];

    partial void OnSelectedChanged(Diagnosis? value) =>
        Replace(Findings, value?.Findings ?? []);

    protected override async Task LoadAsync(CancellationToken token)
    {
        await LoadMachinesAsync(token);
        await LoadHistoryAsync(token);
    }

    private async Task LoadHistoryAsync(CancellationToken token)
    {
        var page = await Api.GetAsync<Page<Diagnosis>>(Query("troubleshooting/history",
            ("equipment_id", Machine?.Id), ("limit", PageSize), ("offset", _offset)), token);
        token.ThrowIfCancellationRequested();
        if (page.Items.Length == 0 && _offset > 0)
        {
            _offset = 0;
            await LoadHistoryAsync(token);
            return;
        }
        var keep = Selected?.Id;
        Replace(History, page.Items);
        Selected = History.FirstOrDefault(d => d.Id == keep) ?? History.FirstOrDefault();
        Range = page.Total == 0 ? "No diagnostics" : $"{_offset + 1} – {_offset + History.Count} of {page.Total}";
        HasPrevious = _offset > 0;
        HasNext = _offset + History.Count < page.Total;
    }

    private bool CanOperate() => User.CanOperate;

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public Task DiagnoseAsync() => RunAsync(async token =>
    {
        var result = await Api.SendAsync<Diagnosis>(HttpMethod.Post, "troubleshooting",
            new { equipment_id = MachineId }, token);
        token.ThrowIfCancellationRequested();
        _offset = 0;
        Selected = result;
        await LoadHistoryAsync(token);
        Notice = $"Diagnostic #{result.Id} saved with {result.Findings.Length} finding(s).";
    });

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public Task SuggestAsync() => RunAsync(async token =>
    {
        if (Selected is null) throw new ArgumentException("Run or select a diagnostic first.");
        var suggestion = await Api.SendAsync<Suggestion>(HttpMethod.Post,
            $"troubleshooting/{Selected.Id}/suggest", new { }, token);
        Notice = $"Suggestion #{suggestion.Id} ready under Maintenance ({suggestion.Category}).";
    });

    [RelayCommand]
    public Task NavigateAsync(string direction) => RunAsync(token =>
    {
        if (direction == "next" && HasNext) _offset += PageSize;
        else if (direction == "back" && HasPrevious) _offset -= PageSize;
        else _offset = 0;
        return LoadHistoryAsync(token);
    });
}
