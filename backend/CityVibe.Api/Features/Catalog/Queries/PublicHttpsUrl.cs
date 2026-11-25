namespace CityVibe.Api.Features.Catalog.Queries;

internal static class PublicHttpsUrl
{
    private const string Letter = "[[:alpha:]А-Яа-яЁё]";
    private const string LetterOrDigit = "[[:alpha:]А-Яа-яЁё0-9]";
    private const string LabelCharacter = "[[:alpha:]А-Яа-яЁё0-9-]";
    private const string Label = LetterOrDigit + "(?:" + LabelCharacter + "{0,61}" + LetterOrDigit + ")?";
    private const string DnsName = @"(?=[[:alpha:]А-Яа-яЁё0-9.-]{1,253}(?::|/|\?|#|\Z))(?:" +
        Label + @"\.)*(?=" + LabelCharacter + "*" + Letter + ")" + Label + @"\.?";
    private const string Octet = "(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])";
    private const string Ipv4 = "(?:" + Octet + @"\.){3}" + Octet;
    private const string Hex = "[A-Fa-f0-9]{1,4}";
    private const string Hextet = "(?:" + Hex + ":)";
    // An embedded IPv4 address takes two of the eight hextet slots.
    private const string Ipv6WithIpv4 = "(?:" + Hextet + "{6}|::" + Hextet + "{0,5}|" +
        Hextet + ":" + Hextet + "{0,4}|" + Hextet + "{2}:" + Hextet + "{0,3}|" +
        Hextet + "{3}:" + Hextet + "{0,2}|" + Hextet + "{4}:" + Hextet + "?|" +
        Hextet + "{5}:)" + Ipv4;
    private const string Ipv6 = @"\[(?:(?:" + Hex + ":){7}" + Hex + "|" +
        "(?:" + Hex + ":){1,7}:|(?:" + Hex + ":){1,6}:" + Hex + "|" +
        "(?:" + Hex + ":){1,5}(?::" + Hex + "){1,2}|" +
        "(?:" + Hex + ":){1,4}(?::" + Hex + "){1,3}|" +
        "(?:" + Hex + ":){1,3}(?::" + Hex + "){1,4}|" +
        "(?:" + Hex + ":){1,2}(?::" + Hex + "){1,5}|" +
        Hex + "(?::" + Hex + "){1,6}|:(?::" + Hex + "){1,7}|::|" +
        Ipv6WithIpv4 +
        @")\]";
    private const string Port = "(?:[0-9]{1,4}|[1-5][0-9]{4}|6[0-4][0-9]{3}|" +
        "65[0-4][0-9]{2}|655[0-2][0-9]|6553[0-5])";
    private const string UrlCharacter = "(?:[A-Za-z0-9._~!$&'()*+,;=:@/-]|%[0-9A-Fa-f]{2})";
    private const string QueryCharacter = "(?:" + UrlCharacter + @"|\?)";

    // Npgsql translates Regex.IsMatch to PostgreSQL, so visibility remains a SQL predicate.
    // Require an explicit host and reject user-info, whitespace and ambiguous backslashes.
    public const string Pattern = @"\Ahttps://(?:" + DnsName + "|" + Ipv4 + "|" + Ipv6 +
        ")(?::" + Port + @")?(?:/" + UrlCharacter + @"*)?(?:\?" + QueryCharacter +
        "*)?(?:#" + QueryCharacter + @"*)?\Z";
}
