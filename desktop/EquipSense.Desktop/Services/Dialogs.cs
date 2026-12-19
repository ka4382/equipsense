using Microsoft.Win32;
using System.Windows;

namespace EquipSense.Desktop.Services;

public interface IDialogs
{
    bool Confirm(string message);
    string? ChooseImport();
    string? ChooseExport(string proposedFileName);
}

public sealed class Dialogs : IDialogs
{
    public bool Confirm(string message) => MessageBox.Show(
        Application.Current.MainWindow, message, "EquipSense", MessageBoxButton.YesNo,
        MessageBoxImage.Question, MessageBoxResult.No) == MessageBoxResult.Yes;

    public string? ChooseImport()
    {
        var picker = new OpenFileDialog { Title = "Import sensor readings", Filter = "CSV files (*.csv)|*.csv" };
        return picker.ShowDialog() == true ? picker.FileName : null;
    }

    public string? ChooseExport(string proposedFileName)
    {
        var picker = new SaveFileDialog
        {
            Title = "Export report",
            FileName = proposedFileName,
            Filter = "CSV files (*.csv)|*.csv",
            DefaultExt = ".csv",
            OverwritePrompt = true
        };
        return picker.ShowDialog() == true ? picker.FileName : null;
    }
}
