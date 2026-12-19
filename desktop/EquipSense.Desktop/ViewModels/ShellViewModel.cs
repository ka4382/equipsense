using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using EquipSense.Desktop.Services;

namespace EquipSense.Desktop.ViewModels;

public sealed partial class ShellViewModel(IApi api, IDialogs dialogs) : ObservableObject
{
    private readonly CancellationTokenSource _lifetime = new();
    public string Server => api.Address.GetLeftPart(UriPartial.Authority);
    [ObservableProperty] public partial string Identifier { get; set; } = "";
    [ObservableProperty] public partial string? LoginError { get; private set; }
    [ObservableProperty] public partial bool SigningIn { get; private set; }
    [ObservableProperty, NotifyPropertyChangedFor(nameof(SignedIn))]
    public partial User? User { get; private set; }
    public bool SignedIn => User is not null;
    [ObservableProperty] public partial PageViewModel[] Pages { get; private set; } = [];
    [ObservableProperty] public partial PageViewModel? Current { get; set; }

    partial void OnCurrentChanged(PageViewModel? oldValue, PageViewModel? newValue)
    {
        oldValue?.Deactivate();
        newValue?.RefreshCommand.Execute(null);
    }

    [RelayCommand]
    public Task TryDemoAsync() => SignInAsync("", demo: true);

    public async Task SignInAsync(string password, bool demo = false)
    {
        if (SigningIn || SignedIn) return;
        if (!demo && (string.IsNullOrWhiteSpace(Identifier) || password.Length == 0))
        {
            LoginError = "Enter both a username or email and a password.";
            return;
        }

        SigningIn = true;
        LoginError = null;
        try
        {
            var user = await api.LoginAsync(Identifier, password, demo, _lifetime.Token);
            if (_lifetime.IsCancellationRequested) return;
            var workspace = new Workspace(api, dialogs, user);
            workspace.Expired += () => ShowLogin("Session expired. Sign in again.");
            User = user;
            Pages = [
                new OverviewViewModel(workspace),
                new EquipmentViewModel(workspace),
                new PredictionViewModel(workspace),
                new MaintenanceViewModel(workspace),
                new TroubleshootingViewModel(workspace),
                new ReportsViewModel(workspace),
                new SettingsViewModel(workspace)
            ];
            Current = Pages[0];
        }
        catch (Exception ex) when (ex is not OutOfMemoryException) { LoginError = PageViewModel.Describe(ex); }
        finally { SigningIn = false; }
    }

    [RelayCommand]
    public async Task SignOutAsync()
    {
        Current?.Deactivate();
        SigningIn = true;
        ShowLogin(null);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        try { await api.LogoutAsync(timeout.Token); }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            LoginError = "Signed out locally. The API could not confirm session revocation.";
        }
        finally { SigningIn = false; }
    }

    private void ShowLogin(string? reason)
    {
        Current = null;
        Pages = [];
        User = null;
        Identifier = "";
        LoginError = reason;
    }

    public void Close()
    {
        Current?.Deactivate();
        _lifetime.Cancel();
        _lifetime.Dispose();
    }
}
