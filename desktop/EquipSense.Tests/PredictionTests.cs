using EquipSense.Desktop.Models;
using EquipSense.Desktop.ViewModels;
using System.Net;
using System.Net.Http;

namespace EquipSense.Tests;

public class PredictionTests
{
    [Theory]
    [InlineData("")]
    [InlineData("NaN")]
    [InlineData("Infinity")]
    [InlineData("-1")]
    [InlineData("350.001")]
    [InlineData("30,1")]
    public void InvalidSensorNumbersFailBeforeSubmission(string input) =>
        Assert.Throws<FormatException>(() => PredictionViewModel.Number(input, "Air", 250, 350));

    [Fact]
    public async Task SuccessfulSubmissionUpdatesHistoryAndReadingId()
    {
        using var api = Fixture.Api((request, _) => Task.FromResult(Fixture.Routes(request)));
        var vm = new PredictionViewModel(Fixture.Context(api));
        await vm.RefreshAsync();
        Assert.Null(vm.Error);
        Assert.Equal(Fixture.Machine.Id, vm.Machine?.Id);
        vm.SampleCommand.Execute("normal");
        vm.Timestamp = "2026-04-22 13:43";
        Assert.Equal(TimeSpan.Zero, vm.ReadInput().RecordedAt?.Offset);
        await vm.PredictAsync();
        Assert.Null(vm.Error);
        Assert.Equal(88, vm.Selected?.ReadingId);
        Assert.Same(vm.Selected, Assert.Single(vm.History));
        Assert.True(vm.Ready);
    }

    [Fact]
    public void ReadOnlySessionDisablesMutations()
    {
        using var api = Fixture.Api((request, _) => Task.FromResult(Fixture.Routes(request)));
        var vm = new PredictionViewModel(Fixture.Context(api, "viewer"));
        Assert.False(vm.PredictCommand.CanExecute(null));
        Assert.False(vm.ImportCommand.CanExecute(null));
        Assert.False(vm.SimulateCommand.CanExecute("start"));
    }

    [Fact]
    public async Task PageChangeCancelsPendingRequestAndResetsBusyState()
    {
        using var api = Fixture.Api(async (_, token) =>
        {
            await Task.Delay(Timeout.InfiniteTimeSpan, token);
            throw new InvalidOperationException();
        });
        var vm = new PredictionViewModel(Fixture.Context(api));
        var loading = vm.RefreshAsync();
        Assert.True(vm.Busy);
        vm.Deactivate();
        await loading;
        Assert.Null(vm.Error);
        Assert.True(vm.Ready);
    }

    [Fact]
    public async Task OfflineStateCanBeRetried()
    {
        var online = false;
        using var api = Fixture.Api((request, _) =>
            online ? Task.FromResult(Fixture.Routes(request)) : throw new HttpRequestException());
        var vm = new PredictionViewModel(Fixture.Context(api));
        await vm.RefreshAsync();
        Assert.Contains("Cannot reach", vm.Error);
        online = true;
        await vm.RefreshAsync();
        Assert.Null(vm.Error);
        Assert.NotNull(vm.Machine);
    }

    [Fact]
    public async Task ExpiredSessionReturnsToSignIn()
    {
        using var api = Fixture.Api((_, _) => Task.FromResult(Fixture.Respond(new { detail = "Expired" }, HttpStatusCode.Unauthorized)));
        var workspace = Fixture.Context(api);
        var expired = false;
        workspace.Expired += () => expired = true;
        await new PredictionViewModel(workspace).RefreshAsync();
        Assert.True(expired);
    }
}
