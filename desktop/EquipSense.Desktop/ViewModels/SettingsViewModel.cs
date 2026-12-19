using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using System.Globalization;
using System.Net.Http;

namespace EquipSense.Desktop.ViewModels;

public sealed partial class SettingsViewModel(Workspace workspace) : PageViewModel(workspace,
    "Settings", "Inspect model policy, workspace risk bands and account details.", "\uE713")
{
    [ObservableProperty] public partial string ReviewText { get; set; } = "";
    [ObservableProperty] public partial string AlertText { get; set; } = "";
    [ObservableProperty] public partial string ModelThreshold { get; private set; } = "—";
    [ObservableProperty] public partial string DisplayName { get; set; } = workspace.User.Name;
    public bool CanEditPolicy => User.IsAdmin;
    public bool CanEditProfile => User.Role != "demo";
    public string RoleLabel => User.Role;
    public string Email => User.Email;
    public string Username => User.Username;
    public string Server => Api.Address.GetLeftPart(UriPartial.Authority);

    protected override async Task LoadAsync(CancellationToken token)
    {
        var policy = await Api.GetAsync<Thresholds>("settings", token);
        ReviewText = policy.ReviewThreshold.ToString("0.####", CultureInfo.InvariantCulture);
        AlertText = policy.AlertThreshold.ToString("0.####", CultureInfo.InvariantCulture);
        ModelThreshold = policy.Threshold.ToString("0.####", CultureInfo.InvariantCulture);
        DisplayName = User.Name;
    }

    private bool IsAdmin() => User.IsAdmin;
    private bool IsMember() => User.Role != "demo";

    [RelayCommand(CanExecute = nameof(IsAdmin))]
    public Task SaveThresholdsAsync() => RunAsync(async token =>
    {
        var review = PredictionViewModel.Number(ReviewText, "Review threshold", 0.0001, 0.9998);
        var alert = PredictionViewModel.Number(AlertText, "Alert threshold", 0.0002, 0.9999);
        if (review >= alert)
            throw new ArgumentException("Review threshold must be strictly lower than the alert threshold.");
        var updated = await Api.SendAsync<Thresholds>(HttpMethod.Put, "settings",
            new { review_threshold = review, alert_threshold = alert }, token);
        ReviewText = updated.ReviewThreshold.ToString("0.####", CultureInfo.InvariantCulture);
        AlertText = updated.AlertThreshold.ToString("0.####", CultureInfo.InvariantCulture);
        ModelThreshold = updated.Threshold.ToString("0.####", CultureInfo.InvariantCulture);
        Notice = "Workspace risk thresholds updated for future predictions.";
    });

    [RelayCommand(CanExecute = nameof(IsMember))]
    public Task SaveProfileAsync() => RunAsync(async token =>
    {
        if (string.IsNullOrWhiteSpace(DisplayName))
            throw new ArgumentException("Enter a non-empty display name.");
        var updated = await Api.SendAsync<User>(HttpMethod.Patch, "auth/profile",
            new { name = DisplayName.Trim() }, token);
        DisplayName = updated.Name;
        Notice = "Display name saved. Sign in again to refresh the sidebar header.";
    });
}
