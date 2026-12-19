using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using EquipSense.Desktop.Models;
using EquipSense.Desktop.Services;
using System.Collections.ObjectModel;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Text.Json;

namespace EquipSense.Desktop.ViewModels;

public sealed class Workspace(IApi api, IDialogs dialogs, User user)
{
    public IApi Api { get; } = api;
    public IDialogs Dialogs { get; } = dialogs;
    public User User { get; } = user;
    public string? EquipmentId { get; set; }
    public event Action? Expired;
    public void Expire() => Expired?.Invoke();
}

public abstract partial class PageViewModel(Workspace workspace, string title, string subtitle, string glyph)
    : ObservableObject
{
    private CancellationTokenSource? _operation;
    protected Workspace Workspace { get; } = workspace;
    protected IApi Api => Workspace.Api;
    public User User => Workspace.User;
    public string Title { get; } = title;
    public string Subtitle { get; } = subtitle;
    public string Glyph { get; } = glyph;
    [ObservableProperty, NotifyPropertyChangedFor(nameof(Ready))]
    public partial bool Busy { get; private set; }
    public bool Ready => !Busy;
    [ObservableProperty] public partial string? Notice { get; protected set; }
    [ObservableProperty] public partial string? Error { get; private set; }
    [ObservableProperty] public partial DateTime? Refreshed { get; private set; }

    protected abstract Task LoadAsync(CancellationToken token);

    [RelayCommand(AllowConcurrentExecutions = true)]
    public Task RefreshAsync() => RunAsync(LoadAsync);

    // A navigation change detaches pending callbacks. Even a slow, late response cannot
    // replace a newer page's loading or error state.
    public void Deactivate()
    {
        var previous = _operation;
        _operation = null;
        previous?.Cancel();
        Busy = false;
    }

    protected async Task RunAsync(Func<CancellationToken, Task> operation)
    {
        if (Busy) return;
        using var source = new CancellationTokenSource();
        _operation = source;
        Busy = true;
        Error = Notice = null;
        try
        {
            await operation(source.Token);
            source.Token.ThrowIfCancellationRequested();
            Refreshed = DateTime.Now;
        }
        catch (OperationCanceledException) when (source.IsCancellationRequested) { }
        catch (ApiException ex) when (ex.Status == HttpStatusCode.Unauthorized)
        {
            if (!source.IsCancellationRequested) Workspace.Expire();
        }
        catch (Exception ex) when (ex is not OutOfMemoryException)
        {
            if (!source.IsCancellationRequested) Error = Describe(ex);
        }
        finally
        {
            if (_operation == source)
            {
                Busy = false;
                _operation = null;
            }
        }
    }

    internal static string Describe(Exception error) => error switch
    {
        ApiException or ArgumentException or FormatException => error.Message,
        HttpRequestException => "Cannot reach the local API. Start the backend, then retry.",
        OperationCanceledException => "The request timed out. Refresh to check for saved changes before retrying.",
        JsonException => "The API returned an unexpected format. Check that both applications are up to date.",
        UnauthorizedAccessException or IOException => "Unable to access this file. Check permissions or choose another location.",
        _ => $"Unable to complete the operation ({error.GetType().Name}). Refresh and retry."
    };

    protected static string Query(string route, params (string Key, object? Value)[] filters)
    {
        var values = filters.Where(x => x.Value is not null and not "")
            .Select(x => x.Value is DateTime date ? $"{x.Key}={date:yyyy-MM-dd}"
                : $"{x.Key}={Uri.EscapeDataString(x.Value!.ToString()!)}");
        var query = string.Join('&', values);
        return query == "" ? route : route + "?" + query;
    }

    protected static void CheckDates(DateTime? from, DateTime? to)
    {
        if (from > to) throw new ArgumentException("Start date must be on or before the end date.");
    }

    protected async Task<Equipment[]> GetEquipmentAsync(CancellationToken token, bool activeOnly = true)
    {
        List<Equipment> records = [];
        Page<Equipment> page;
        do
        {
            page = await Api.GetAsync<Page<Equipment>>(Query("equipment",
                ("status", activeOnly ? "active" : null), ("offset", records.Count), ("limit", 500)), token);
            records.AddRange(page.Items);
        } while (records.Count < page.Total && page.Items.Length > 0);
        token.ThrowIfCancellationRequested();
        return records.ToArray();
    }

    protected static void Replace<T>(ObservableCollection<T> collection, IEnumerable<T> rows)
    {
        collection.Clear();
        foreach (var row in rows) collection.Add(row);
    }
}

public abstract partial class MachinePage(Workspace workspace, string title, string subtitle, string glyph)
    : PageViewModel(workspace, title, subtitle, glyph)
{
    [ObservableProperty] public partial Equipment[] Machines { get; protected set; } = [];
    [ObservableProperty] public partial Equipment? Machine { get; set; }

    protected async Task LoadMachinesAsync(CancellationToken token)
    {
        var id = Workspace.EquipmentId ?? Machine?.Id;
        Machines = await GetEquipmentAsync(token);
        Machine = Machines.FirstOrDefault(m => m.Id == id) ?? Machines.FirstOrDefault();
    }

    partial void OnMachineChanged(Equipment? value)
    {
        if (value is not null) Workspace.EquipmentId = value.Id;
        if (!Busy && value is not null) RefreshCommand.Execute(null);
    }

    protected string MachineId => Machine?.Id ?? throw new ArgumentException("Select an active machine first.");
}
