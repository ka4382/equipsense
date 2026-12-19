using EquipSense.Desktop.ViewModels;
using System.Windows;
using System.Windows.Input;

namespace EquipSense.Desktop;

public partial class MainWindow : Window
{
    public ShellViewModel Shell { get; }

    public MainWindow(ShellViewModel shell)
    {
        InitializeComponent();
        Shell = shell;
        DataContext = shell;
        Width = Math.Min(Width, SystemParameters.WorkArea.Width);
        Height = Math.Min(Height, SystemParameters.WorkArea.Height);
        Loaded += (_, _) => IdentifierBox.Focus();
        shell.PropertyChanged += (_, e) =>
        {
            if (e.PropertyName == nameof(Shell.Current)) ContentScroll.ScrollToTop();
            if (e.PropertyName == nameof(Shell.SignedIn)) Password.Clear();
        };
        KeyDown += (_, e) =>
        {
            if (e.Key == Key.F5 && shell.Current?.Ready == true) shell.Current.RefreshCommand.Execute(null);
        };
        Closed += (_, _) => shell.Close();
    }

    private async void SignIn_Click(object sender, RoutedEventArgs e)
    {
        var task = Shell.SignInAsync(Password.Password);
        Password.Clear();
        await task;
    }
}
