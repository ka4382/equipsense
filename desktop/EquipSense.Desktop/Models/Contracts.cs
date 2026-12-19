namespace EquipSense.Desktop.Models;

public sealed record Page<T>(T[] Items, int Total);

public sealed record User(int Id, string Email, string Username, string Name, string Role, bool Active)
{
    public bool CanOperate => Role is "admin" or "engineer";
    public bool IsAdmin => Role == "admin";
}

public sealed record Session(User User, string Csrf)
{
    // A record's default string representation would expose the CSRF token.
    public override string ToString() => $"Session ({User.Role})";
}

public sealed record Equipment(
    string Id, string Name, string Model, string Location, string ProductType,
    DateOnly CommissionedOn, DateOnly? LastInspection, int IntervalDays, string Notes,
    string Status, string Risk, double? Score, DateTimeOffset? LastReading, DateOnly? NextDue)
{
    public string Label => $"{Name}  ·  {Id}";
    public string ProductLabel => $"Type {ProductType}  ·  {Location}";
}

public sealed record Reading(
    string EquipmentId, double AirTemp, double ProcessTemp, double Rpm,
    double Torque, double ToolWear, DateTimeOffset? RecordedAt = null);

public sealed record Prediction(
    int Id, int ReadingId, string EquipmentId, string ProductType, string Source,
    double AirTemp, double ProcessTemp, double Rpm, double Torque, double ToolWear,
    double Score, string Risk, bool Failure, string Model, string Version, double Threshold,
    DateTimeOffset RecordedAt, DateTimeOffset CreatedAt, string[] Contributors)
{
    public string Classification => Failure ? "Failure class" : "Non-failure class";
    public string ModelLabel => $"{Model}  ·  {Version}";
    public string ThresholdLabel => $"Score {(Failure ? "≥" : "<")} {Threshold:0.####} cutoff";
    public string MeasurementLabel => $"{ProcessTemp:0.#} K   /   {Rpm:0} rpm   /   {Torque:0.#} Nm   /   {ToolWear:0.#} min";
}

public sealed record Summary(
    int Total, int Recent, int Normal, int Review, int Elevated, int OpenOrders,
    int Overdue, int ActiveAlerts, DateTimeOffset UpdatedAt)
{
    public int Unrated => Math.Max(0, Total - Normal - Review - Elevated);
}

public sealed record Alert(int Id, string EquipmentId, int? PredictionId, string Message,
    string Risk, bool Acknowledged, DateTimeOffset CreatedAt);

public sealed record Simulation(string State, string? EquipmentId, string? Scenario, int Speed, int Count);
public sealed record ImportResult(int Imported);
public sealed record Thresholds(double ReviewThreshold, double AlertThreshold, double Threshold);

public sealed record WorkEvent(string Status, DateTimeOffset CreatedAt, string Notes);

public sealed record WorkOrder(
    int Id, string EquipmentId, string Category, string Description, string Priority,
    DateOnly DueDate, string Technician, string Notes, string Status, DateTimeOffset CreatedAt,
    DateTimeOffset? CompletedAt, string? CancelReason, int? PredictionId, int? SuggestionId, WorkEvent[]? Events)
{
    public bool IsOpen => Status is not ("Completed" or "Cancelled");
    public bool Overdue => IsOpen && DueDate < DateOnly.FromDateTime(DateTime.UtcNow);
    public string DueLabel => Overdue ? $"Overdue  ·  {DueDate:dd MMM}" : DueDate.ToString("dd MMM yyyy");
    public string Reference => $"WO-{Id:D4}";
}

public sealed record Suggestion(int Id, string EquipmentId, string Category, string Description,
    DateTimeOffset CreatedAt, int? PredictionId, DateOnly DueDate);

public sealed record Finding(string Rule, string Condition, string Evidence, string Factor,
    string Verification, string Category, string Escalation);

public sealed record Diagnosis(int Id, string EquipmentId, DateTimeOffset CreatedAt, Finding[] Findings);
