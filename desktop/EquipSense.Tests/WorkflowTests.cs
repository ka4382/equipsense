using EquipSense.Desktop.Models;
using EquipSense.Desktop.ViewModels;
using System.IO;
using System.Net;
using System.Net.Http;

namespace EquipSense.Tests;

public class WorkflowTests
{
    private static readonly Finding SampleFinding = new(
        "wear", "Tool wear >= 200 min", "220 min", "Accumulated tool use",
        "Inspect wear counter.", "Preventive", "Escalate if persistent.");
    private static readonly Diagnosis SampleDiagnosis = new(
        7, Fixture.Machine.Id, DateTimeOffset.UtcNow, [SampleFinding]);
    private static readonly Suggestion SampleSuggestion = new(
        12, Fixture.Machine.Id, "Preventive", "Inspect wear", DateTimeOffset.UtcNow, null, new DateOnly(2026, 12, 25));
    private static readonly Alert SampleAlert = new(
        3, Fixture.Machine.Id, 10, "Score reached alert threshold", "Elevated", false, DateTimeOffset.UtcNow);

    [Fact]
    public async Task TroubleshootingRunsDiagnosticAndCreatesSuggestion()
    {
        using var api = Fixture.Api((request, _) => Task.FromResult(request.RequestUri!.AbsolutePath switch
        {
            "/api/equipment" => Fixture.Respond(new Page<Equipment>([Fixture.Machine], 1)),
            "/api/troubleshooting" when request.Method == HttpMethod.Post => Fixture.Respond(SampleDiagnosis, HttpStatusCode.Created),
            "/api/troubleshooting/history" => Fixture.Respond(new Page<Diagnosis>([SampleDiagnosis], 1)),
            "/api/troubleshooting/7/suggest" when request.Method == HttpMethod.Post => Fixture.Respond(SampleSuggestion),
            _ => throw new InvalidOperationException("Unexpected " + request.RequestUri)
        }));
        var vm = new TroubleshootingViewModel(Fixture.Context(api));
        await vm.RefreshAsync();
        Assert.Null(vm.Error);
        await vm.DiagnoseAsync();
        Assert.Null(vm.Error);
        Assert.Equal(7, vm.Selected?.Id);
        Assert.Single(vm.Findings);
        await vm.SuggestAsync();
        Assert.Null(vm.Error);
        Assert.Contains("Suggestion #12", vm.Notice);
    }

    [Fact]
    public async Task ReportsExportsCsvAndAcknowledgesAlert()
    {
        var temp = Path.Combine(Path.GetTempPath(), $"eq-export-{Guid.NewGuid():N}.csv");
        try
        {
            var dialogs = new TestDialogs { Path = temp };
            using var api = Fixture.Api((request, _) => Task.FromResult(request.RequestUri!.AbsolutePath switch
            {
                "/api/equipment" => Fixture.Respond(new Page<Equipment>([Fixture.Machine], 1)),
                "/api/alerts" => Fixture.Respond(new Page<Alert>([SampleAlert], 1)),
                "/api/alerts/3" when request.Method == HttpMethod.Patch => Fixture.Respond(SampleAlert with { Acknowledged = true }),
                "/api/reports/equipment/export" => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("id,name\nPRESS-1,Press\n") },
                _ => throw new InvalidOperationException("Unexpected " + request.RequestUri)
            }));
            var vm = new ReportsViewModel(new Workspace(api, dialogs, Fixture.Operator));
            await vm.RefreshAsync();
            Assert.Null(vm.Error);
            Assert.Single(vm.Alerts);
            await vm.ExportAsync();
            Assert.Null(vm.Error);
            Assert.True(File.Exists(temp));
            Assert.Contains("PRESS-1", await File.ReadAllTextAsync(temp));
            await vm.AcknowledgeAsync(SampleAlert);
            Assert.Null(vm.Error);
            Assert.Contains("#3", vm.Notice);
        }
        finally { if (File.Exists(temp)) File.Delete(temp); }
    }

    [Fact]
    public async Task SettingsValidatesOrderAndSavesAdminThresholds()
    {
        using var api = Fixture.Api((request, _) => Task.FromResult(request.RequestUri!.AbsolutePath switch
        {
            "/api/settings" when request.Method == HttpMethod.Get => Fixture.Respond(new Thresholds(0.4, 0.7, 0.74)),
            "/api/settings" when request.Method == HttpMethod.Put => Fixture.Respond(new Thresholds(0.3, 0.8, 0.74)),
            "/api/auth/profile" when request.Method == HttpMethod.Patch => Fixture.Respond(Fixture.Operator with { Role = "admin", Name = "Lead Admin" }),
            _ => throw new InvalidOperationException("Unexpected " + request.RequestUri)
        }));
        var vm = new SettingsViewModel(Fixture.Context(api, "admin"));
        await vm.RefreshAsync();
        Assert.Equal("0.74", vm.ModelThreshold);
        vm.ReviewText = "0.85";
        vm.AlertText = "0.75";
        await vm.SaveThresholdsAsync();
        Assert.Contains("strictly lower", vm.Error);
        vm.ReviewText = "0.3";
        vm.AlertText = "0.8";
        await vm.SaveThresholdsAsync();
        Assert.Null(vm.Error);
        Assert.Contains("updated", vm.Notice);
        vm.DisplayName = "Lead Admin";
        await vm.SaveProfileAsync();
        Assert.Null(vm.Error);
        Assert.Equal("Lead Admin", vm.DisplayName);
    }

    [Fact]
    public void ViewerCannotMutateSettingsOrTroubleshooting()
    {
        using var api = Fixture.Api((_, _) => throw new InvalidOperationException());
        var ctx = Fixture.Context(api, "viewer");
        Assert.False(new TroubleshootingViewModel(ctx).DiagnoseCommand.CanExecute(null));
        Assert.False(new TroubleshootingViewModel(ctx).SuggestCommand.CanExecute(null));
        Assert.False(new SettingsViewModel(ctx).SaveThresholdsCommand.CanExecute(null));
        Assert.True(new SettingsViewModel(ctx).SaveProfileCommand.CanExecute(null));
        Assert.False(new SettingsViewModel(Fixture.Context(api, "demo")).SaveProfileCommand.CanExecute(null));
    }
}
