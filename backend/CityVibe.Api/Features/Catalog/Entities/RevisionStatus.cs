namespace CityVibe.Api.Features.Catalog.Entities;

public enum RevisionStatus
{
    Draft = 1,
    PendingReview = 2,
    UnderReview = 3,
    Approved = 4,
    NeedsInfo = 5,
    Rejected = 6,
    Published = 7,
    Superseded = 8
}
