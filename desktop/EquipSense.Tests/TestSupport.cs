using EquipSense.Desktop.Models;
using EquipSense.Desktop.Services;
using EquipSense.Desktop.ViewModels;
using System.Net;
using System.Net.Http;
using System.Net.Http.Json;
using System.Text.Json;

namespace EquipSense.Tests;

internal sealed class TestHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> callback)
    : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        => callback(request, cancellationToken);
}

internal sealed class TestDialogs : IDialogs
{
    public bool Accepted { get; set; } = true;
    public string? Path { get; set; }
    public bool Confirm(string message) => Accepted;
    public string? ChooseImport() => Path;
    public string? ChooseExport(string proposedFileName) => Path;
}

internal static class Fixture
{
    public static readonly Equipment Machine = new("PRESS-1", "Press", "P-200", "Plant A", "L",
        new DateOnly(2025, 1, 1), null, 90, "", "active", "Normal", 0.04, null, null);
    public static readonly Prediction Saved = new(10, 88, Machine.Id, "L", "manual", 300, 310, 1500, 40, 60,
        0.08, "Normal", false, "test classifier", "test-version", 0.25, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow, ["Torque"]);
    public static readonly User Operator = new(1, "operator@example.test", "operator", "Test Engineer", "engineer", true);
    public static readonly Session Session = new(Operator, Guid.NewGuid().ToString("N"));
    public static Workspace Context(IApi api, string role = "engineer") =>
        new(api, new TestDialogs(), Operator with { Role = role });
    public static ApiClient Api(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler) =>
        new("http://127.0.0.1:8011", new TestHandler(handler));

    public static HttpResponseMessage Respond(object value, HttpStatusCode status = HttpStatusCode.OK) =>
        new(status)
        {
            Content = JsonContent.Create(value, options: new JsonSerializerOptions
            {
                PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower
            })
        };

    public static HttpResponseMessage Routes(HttpRequestMessage request) => request.RequestUri!.AbsolutePath switch
    {
        "/api/auth/login" or "/api/auth/demo" => Respond(Session),
        "/api/equipment" => Respond(new Page<Equipment>([Machine], 1)),
        "/api/predictions" when request.Method == HttpMethod.Post => Respond(Saved),
        "/api/predictions" => Respond(new Page<Prediction>([], 0)),
        "/api/simulation" => Respond(new Simulation("stopped", null, "normal", 1, 0)),
        _ => throw new InvalidOperationException("Unexpected request " + request.RequestUri.AbsolutePath)
    };
}
