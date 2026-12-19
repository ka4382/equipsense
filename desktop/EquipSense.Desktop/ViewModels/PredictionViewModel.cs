using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using System.Collections.ObjectModel;
using System.Globalization;
using System.Net.Http;

namespace EquipSense.Desktop.ViewModels;

public sealed partial class PredictionViewModel(Workspace workspace) : MachinePage(
    workspace, "Risk prediction", "Capture a reading and classify the current operating condition.", "\uE9D9")
{
    [ObservableProperty] public partial string Air { get; set; } = "";
    [ObservableProperty] public partial string Process { get; set; } = "";
    [ObservableProperty] public partial string Speed { get; set; } = "";
    [ObservableProperty] public partial string Torque { get; set; } = "";
    [ObservableProperty] public partial string Wear { get; set; } = "";
    [ObservableProperty] public partial string Timestamp { get; set; } = "";
    [ObservableProperty] public partial Prediction? Selected { get; set; }
    [ObservableProperty] public partial Simulation? Simulation { get; private set; }
    [ObservableProperty] public partial string Scenario { get; set; } = "normal";
    [ObservableProperty] public partial int Rate { get; set; } = 1;
    public string[] Scenarios { get; } = ["normal", "heat", "wear", "torque", "combined"];
    public int[] Rates { get; } = [1, 2, 5];
    public ObservableCollection<Prediction> History { get; } = [];

    protected override async Task LoadAsync(CancellationToken token)
    {
        await LoadMachinesAsync(token);
        await LoadHistoryAsync(token);
        if (User.CanOperate) Simulation = await Api.GetAsync<Simulation>("simulation", token);
    }

    private async Task LoadHistoryAsync(CancellationToken token)
    {
        var rows = Machine is null ? [] : (await Api.GetAsync<Page<Prediction>>(
            Query("predictions", ("equipment_id", MachineId), ("limit", 50)), token)).Items;
        token.ThrowIfCancellationRequested();
        Replace(History, rows);
        Selected = History.FirstOrDefault();
    }

    [RelayCommand]
    private void Sample(string mode)
    {
        (Air, Process, Speed, Torque, Wear) = mode == "normal"
            ? ("300", "310", "1500", "40", "60") : ("302", "310", "1300", "70", "220");
        Timestamp = "";
    }

    public Reading ReadInput()
    {
        DateTimeOffset? at = null;
        if (!string.IsNullOrWhiteSpace(Timestamp))
        {
            if (!DateTimeOffset.TryParseExact(Timestamp.Trim(), "yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture,
                    DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var value))
                throw new FormatException("Use YYYY-MM-DD HH:mm in UTC or leave the timestamp empty.");
            at = value;
        }
        return new Reading(MachineId,
            Number(Air, "Air temperature", 250, 350),
            Number(Process, "Process temperature", 250, 400),
            Number(Speed, "Rotational speed", 1, 5000),
            Number(Torque, "Torque", 0, 150),
            Number(Wear, "Tool wear", 0, 500), at);
    }

    public static double Number(string text, string label, double low, double high)
    {
        if (!double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var number) ||
            !double.IsFinite(number) || number < low || number > high)
            throw new FormatException($"{label} must be a number between {low} and {high}. Use a decimal point.");
        return number;
    }

    private bool CanOperate() => User.CanOperate;

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public Task PredictAsync() => RunAsync(async token =>
    {
        var result = await Api.SendAsync<Prediction>(HttpMethod.Post, "predictions", ReadInput(), token);
        token.ThrowIfCancellationRequested();
        History.Insert(0, result);
        if (History.Count > 50) History.RemoveAt(History.Count - 1);
        Selected = result;
        Notice = $"Saved reading {result.ReadingId} and prediction {result.Id}.";
    });

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public Task ImportAsync() => RunAsync(async token =>
    {
        var path = Workspace.Dialogs.ChooseImport();
        if (path is null) return;
        var count = await Api.ImportAsync(path, token);
        Notice = $"Imported {count} readings. Select each machine to view its history.";
        await LoadHistoryAsync(token);
    });

    [RelayCommand(CanExecute = nameof(CanOperate))]
    public Task SimulateAsync(string action) => RunAsync(async token =>
    {
        Simulation = await Api.SendAsync<Simulation>(HttpMethod.Post, "simulation",
            new { action, equipment_id = MachineId, scenario = Scenario, speed = Rate }, token);
        Notice = $"Shared simulator {Simulation.State}. Use Refresh to fetch the latest readings.";
        await LoadHistoryAsync(token);
    });
}
