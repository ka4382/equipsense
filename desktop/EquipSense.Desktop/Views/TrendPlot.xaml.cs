using EquipSense.Desktop.ViewModels;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using System.Windows.Threading;

namespace EquipSense.Desktop.Views;

/// <summary>Draw each plot off the UI thread. Ignore outdated render requests after a resize or navigation.</summary>
public partial class TrendPlot : UserControl
{
    public static readonly DependencyProperty SeriesProperty = DependencyProperty.Register(
        nameof(Series), typeof(TrendSeries), typeof(TrendPlot),
        new PropertyMetadata(null, (sender, _) => ((TrendPlot)sender).Schedule()));

    public TrendSeries? Series
    {
        get => (TrendSeries?)GetValue(SeriesProperty);
        set => SetValue(SeriesProperty, value);
    }

    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromMilliseconds(100) };
    private int _revision;

    public TrendPlot()
    {
        InitializeComponent();
        _timer.Tick += Draw;
        SizeChanged += (_, _) => Schedule();
        Loaded += (_, _) => Schedule();
        Unloaded += (_, _) => { _timer.Stop(); _revision++; };
    }

    private void Schedule()
    {
        _revision++;
        _timer.Stop();
        if (IsLoaded && ActualWidth > 0 && ActualHeight > 0) _timer.Start();
    }

    private async void Draw(object? sender, EventArgs args)
    {
        _timer.Stop();
        var revision = _revision;
        Graph.Source = null;
        Hint.Visibility = Visibility.Visible;
        if (Series is not { Values.Length: > 0 } data)
        {
            Hint.Text = "No measurements in this range.";
            return;
        }
        Hint.Text = "Drawing trend…";
        var width = (int)Math.Clamp(ActualWidth, 280, 1800);
        var height = (int)Math.Clamp(ActualHeight, 110, 900);
        try
        {
            var image = await Task.Run(() => RenderTrend(data, width, height));
            if (_revision != revision) return;
            Graph.Source = image;
            Hint.Visibility = Visibility.Collapsed;
        }
        catch (Exception error) when (error is not OutOfMemoryException)
        {
            if (_revision == revision) Hint.Text = $"Chart unavailable ({error.GetType().Name}). Use the readings table.";
        }
    }

    internal static BitmapImage RenderTrend(TrendSeries data, int width, int height)
    {
        using var plot = new ScottPlot.Plot();
        var line = plot.Add.Scatter(data.Times, data.Values);
        line.Color = ScottPlot.Color.FromHex("#225DE1");
        line.LineWidth = 2.3f;
        line.MarkerSize = data.Values.Length > 45 ? 0 : 5;
        plot.Axes.DateTimeTicksBottom();
        plot.Axes.Color(ScottPlot.Color.FromHex("#526780"));
        plot.Grid.MajorLineColor = ScottPlot.Color.FromHex("#E7EEF6");
        plot.Axes.Top.IsVisible = false;
        plot.Axes.Right.IsVisible = false;
        if (data.Times[0] == data.Times[^1])
        {
            var time = data.Times[0].ToOADate();
            plot.Axes.AutoScale();
            plot.Axes.SetLimitsX(time - 1d / 1440, time + 1d / 1440);
        }
        using var stream = new MemoryStream(plot.GetImageBytes(width, height, ScottPlot.ImageFormat.Png));
        var image = new BitmapImage();
        image.BeginInit();
        image.CacheOption = BitmapCacheOption.OnLoad;
        image.StreamSource = stream;
        image.EndInit();
        image.Freeze();
        return image;
    }
}
