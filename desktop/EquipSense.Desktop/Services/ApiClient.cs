using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using EquipSense.Desktop.Models;

namespace EquipSense.Desktop.Services;

public sealed class ApiException(HttpStatusCode status, string message) : Exception(message)
{
    public HttpStatusCode Status { get; } = status;
}

public interface IApi
{
    Uri Address { get; }
    Task<User> LoginAsync(string identifier, string password, bool demo, CancellationToken token);
    Task LogoutAsync(CancellationToken token);
    Task<T> GetAsync<T>(string route, CancellationToken token);
    Task<T> SendAsync<T>(HttpMethod method, string route, object data, CancellationToken token);
    Task<int> ImportAsync(string fileName, CancellationToken token);
    Task ExportAsync(string route, string destination, CancellationToken token);
}

/// <summary>One in-memory cookie jar per session. All routes are relative to the loopback API.</summary>
public sealed class ApiClient : IApi, IDisposable
{
    private readonly HttpClient _http;
    private readonly CookieContainer _cookies = new();
    private string? _csrf;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };
    public Uri Address => _http.BaseAddress!;

    public ApiClient(string address, HttpMessageHandler? handler = null)
    {
        if (!Uri.TryCreate(address, UriKind.Absolute, out var origin) ||
            !origin.IsLoopback || origin.Scheme is not ("http" or "https") ||
            origin.UserInfo.Length > 0 || origin.PathAndQuery != "/" || origin.Fragment.Length > 0)
            throw new ArgumentException("EQUIPSENSE_API_URL must be a loopback origin such as http://127.0.0.1:8000.");

        _http = new HttpClient(handler ?? new HttpClientHandler
        {
            AllowAutoRedirect = false,
            CookieContainer = _cookies,
            UseProxy = false
        })
        {
            BaseAddress = new Uri(origin, "api/"),
            Timeout = TimeSpan.FromSeconds(35)
        };
    }

    public async Task<User> LoginAsync(string identifier, string password, bool demo, CancellationToken token)
    {
        ForgetSession();
        var session = demo
            ? await SendAsync<Session>(HttpMethod.Post, "auth/demo", new { }, token)
            : await SendAsync<Session>(HttpMethod.Post, "auth/login",
                new { identifier = identifier.Trim(), password, remember = false }, token);
        _csrf = session.Csrf;
        return session.User;
    }

    public async Task LogoutAsync(CancellationToken token)
    {
        try
        {
            using var response = await RequestAsync(HttpMethod.Post, "auth/logout", JsonContent.Create(new { }), token);
        }
        finally { ForgetSession(); }
    }

    private void ForgetSession()
    {
        _csrf = null;
        foreach (Cookie cookie in _cookies.GetAllCookies()) cookie.Expired = true;
    }

    public Task<T> GetAsync<T>(string route, CancellationToken token) =>
        ReadAsync<T>(HttpMethod.Get, route, null, token);

    public Task<T> SendAsync<T>(HttpMethod method, string route, object data, CancellationToken token) =>
        ReadAsync<T>(method, route, JsonContent.Create(data, options: Json), token);

    public async Task<int> ImportAsync(string fileName, CancellationToken token)
    {
        using var form = new MultipartFormDataContent();
        await using var stream = File.OpenRead(fileName);
        form.Add(new StreamContent(stream), "file", Path.GetFileName(fileName));
        var result = await ReadAsync<ImportResult>(HttpMethod.Post, "readings/import", form, token);
        return result.Imported;
    }

    public async Task ExportAsync(string route, string destination, CancellationToken token)
    {
        using var response = await RequestAsync(HttpMethod.Get, route, null, token);
        // Complete the download beside the destination, so cancellation preserves previous exports.
        var temporary = destination + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            await using (var output = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None, 65536, true))
                await response.Content.CopyToAsync(output, token);
            token.ThrowIfCancellationRequested();
            File.Move(temporary, destination, overwrite: true);
        }
        finally { File.Delete(temporary); }
    }

    private async Task<T> ReadAsync<T>(HttpMethod method, string route, HttpContent? content, CancellationToken token)
    {
        using var response = await RequestAsync(method, route, content, token);
        return await response.Content.ReadFromJsonAsync<T>(Json, token)
            ?? throw new JsonException("Expected a response object.");
    }

    private async Task<HttpResponseMessage> RequestAsync(HttpMethod method, string route, HttpContent? content, CancellationToken token)
    {
        using var request = new HttpRequestMessage(method, new Uri(Address, route)) { Content = content };
        if (request.RequestUri is null || !Address.IsBaseOf(request.RequestUri))
            throw new ArgumentException("Only local API routes are allowed.");
        if (method != HttpMethod.Get && _csrf is not null)
            request.Headers.Add("X-CSRF-Token", _csrf);

        var start = Stopwatch.GetTimestamp();
        var response = await _http.SendAsync(request, token);
        // Do not log request bodies, cookies or potentially sensitive query strings.
        Trace.WriteLine(JsonSerializer.Serialize(new
        {
            method = method.Method,
            resource = route.Split('/', '?')[0],
            status = (int)response.StatusCode,
            elapsed_ms = Math.Round(Stopwatch.GetElapsedTime(start).TotalMilliseconds, 1)
        }));
        if (response.IsSuccessStatusCode) return response;
        using (response)
        {
            var message = $"The service returned HTTP {(int)response.StatusCode}. Retry in a moment.";
            try
            {
                using var error = JsonDocument.Parse(await response.Content.ReadAsStringAsync(token));
                if (error.RootElement.TryGetProperty("detail", out var detail))
                    message = detail.ValueKind switch
                    {
                        JsonValueKind.String => detail.GetString() ?? message,
                        JsonValueKind.Array when detail.GetArrayLength() > 0 =>
                            string.Join("  ", detail.EnumerateArray().Take(3).Select(ValidationError)),
                        _ => message
                    };
            }
            catch (JsonException) { /* Non-JSON server errors use the status message above. */ }
            throw new ApiException(response.StatusCode, message);
        }
    }

    private static string ValidationError(JsonElement error)
    {
        var label = error.TryGetProperty("loc", out var loc) && loc.ValueKind == JsonValueKind.Array
            ? loc.EnumerateArray().LastOrDefault().ToString().Replace('_', ' ') : "Field";
        var message = error.TryGetProperty("msg", out var msg) ? msg.GetString() : "Invalid input";
        return $"{label}: {message}";
    }

    public void Dispose() => _http.Dispose();
}
