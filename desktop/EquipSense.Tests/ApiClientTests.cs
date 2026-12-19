using EquipSense.Desktop.Models;
using EquipSense.Desktop.Services;
using System.Net;
using System.Net.Http;
using System.Text.Json;

namespace EquipSense.Tests;

public class ApiClientTests
{
    [Theory]
    [InlineData("https://example.org")]
    [InlineData("http://user@example.org")]
    [InlineData("http://127.0.0.1:8000/api")]
    [InlineData("file:///C:/files")]
    public void RejectNonLocalOrAmbiguousOrigins(string origin) =>
        Assert.Throws<ArgumentException>(() => new ApiClient(origin));

    [Fact]
    public async Task MutationsCarryCsrfAndReadingsMapBySnakeCase()
    {
        var seen = new List<string>();
        using var api = Fixture.Api(async (request, token) =>
        {
            seen.Add(request.RequestUri!.AbsolutePath);
            if (request.RequestUri.AbsolutePath == "/api/auth/login")
            {
                Assert.False(request.Headers.Contains("X-CSRF-Token"));
                var input = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(token));
                Assert.Equal("operator", input.RootElement.GetProperty("identifier").GetString());
                Assert.False(input.RootElement.GetProperty("remember").GetBoolean());
            }
            else if (request.Method != HttpMethod.Get)
            {
                Assert.Equal(Fixture.Session.Csrf, Assert.Single(request.Headers.GetValues("X-CSRF-Token")));
                var input = JsonDocument.Parse(await request.Content!.ReadAsStringAsync(token));
                Assert.Equal(300, input.RootElement.GetProperty("air_temp").GetDouble());
                Assert.False(input.RootElement.TryGetProperty("recorded_at", out _));
            }
            else Assert.False(request.Headers.Contains("X-CSRF-Token"));
            return Fixture.Routes(request);
        });
        var user = await api.LoginAsync(" operator ", Guid.NewGuid().ToString(), false, default);
        Assert.Equal("engineer", user.Role);
        var fleet = await api.GetAsync<Page<Equipment>>("equipment", default);
        var machine = Assert.Single(fleet.Items);
        var score = await api.SendAsync<Prediction>(HttpMethod.Post, "predictions", new Reading(machine.Id, 300, 310, 1500, 40, 60), default);
        Assert.Equal("L", score.ProductType);
        Assert.Equal(88, score.ReadingId);
        Assert.Equal(0.08, score.Score);
        Assert.Equal(["/api/auth/login", "/api/equipment", "/api/predictions"], seen);
    }

    [Fact]
    public async Task ValidationErrorsExposeFieldAndReasonOnly()
    {
        using var api = Fixture.Api((_, _) => Task.FromResult(Fixture.Respond(new
        {
            detail = new[] { new { loc = new[] { "body", "air_temp" }, msg = "Too low", input = "sensitive" } }
        }, HttpStatusCode.UnprocessableEntity)));
        var error = await Assert.ThrowsAsync<ApiException>(() => api.GetAsync<Equipment>("equipment/a", default));
        Assert.Equal("air temp: Too low", error.Message);
    }

    [Fact]
    public async Task RelativeRouteCannotRedirectCredentials()
    {
        using var api = Fixture.Api((_, _) => throw new InvalidOperationException());
        await Assert.ThrowsAsync<ArgumentException>(() => api.GetAsync<User>("//example.org/", default));
    }
}
