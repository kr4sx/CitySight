// Loaded only into the local test server. Provider traffic is deterministic.
// The RPCs still use the real disposable PostgREST database.
const nativeFetch = global.fetch;
global.fetch = async (resource, init) => {
  const url = new URL(
    typeof resource === "string" ? resource : (resource.url ?? resource.href),
  );
  if (url.hostname === "publicapi.traffy.in.th") {
    return Response.json({
      results: [
        {
          ticket_id: "fixture-api",
          coords: [100.53, 13.74],
          description: "ถังขยะเต็ม",
          timestamp: "2026-01-01T00:00:00Z",
        },
      ],
    });
  }
  if (url.hostname === "overpass-api.de")
    return Response.json({
      elements: [
        {
          type: "node",
          id: 123,
          lon: 100.53,
          lat: 13.74,
          tags: { amenity: "waste_basket" },
        },
      ],
    });
  if (url.hostname === "127.0.0.1") {
    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const base = new URL(process.env.BINSIGHT_TEST_POSTGREST_URL);
      return nativeFetch(
        new URL(url.pathname.slice("/rest/v1".length), base),
        init,
      );
    }
    return nativeFetch(resource, init);
  }
  throw Error("Unexpected fixture network destination");
};
