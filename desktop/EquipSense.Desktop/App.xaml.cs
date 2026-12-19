using EquipSense.Desktop.Services;
using EquipSense.Desktop.ViewModels;
using System.Windows;

namespace EquipSense.Desktop;

public partial class App : Application
{
    private ApiClient? _api;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);
        try
        {
            _api = new ApiClient(Environment.GetEnvironmentVariable("EQUIPSENSE_API_URL")
                ?? "http://127.0.0.1:8000");
        }
        catch (ArgumentException ex)
        {
            MessageBox.Show(ex.Message, "EquipSense configuration", MessageBoxButton.OK, MessageBoxImage.Error);
            Shutdown(1);
            return;
        }
        MainWindow = new MainWindow(new ShellViewModel(_api, new Dialogs()));
        MainWindow.Show();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        _api?.Dispose();
        base.OnExit(e);
    }
}
