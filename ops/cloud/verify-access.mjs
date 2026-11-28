// Read-only checks for the authorised targets. Never serialise provider payloads or errors.
const projectRef = "uzvvtwkmqooienbgvzxl";
const organisation = "wilgravspdblggosfskb";
const vercelProject = "prj_xnShFSzmDjERno3E2PNd0JpdU0GL";
const vercelTeam = "team_waWVSGNBMLO1Oaiw9TcXsLBe";

async function read(provider, credential, url) {
  const token = process.env[credential];
  if (!token) throw new Error(provider + " management binding absent");
  const response = await fetch(url, {
    headers: { Authorization: "Bearer " + token },
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(provider + " HTTP " + response.status);
  return response.json();
}

async function supabase() {
  const endpoint = "https://api.supabase.com/v1/projects/" + projectRef;
  const project = await read("Supabase", "SUPABASE_ACCESS_TOKEN", endpoint);
  if ((project.ref ?? project.id) !== projectRef || project.name !== "citysight" ||
      project.organization_id !== organisation || project.region !== "ap-southeast-1")
    throw new Error("Supabase project identity mismatch");
  const ledger = await read("Supabase", "SUPABASE_ACCESS_TOKEN", endpoint + "/database/migrations");
  if (!Array.isArray(ledger)) throw new Error("Supabase migration ledger unavailable");
  console.log("Supabase target verified. Ledger rows:", ledger.length);
}

async function vercel() {
  const url = new URL("https://api.vercel.com/v9/projects/" + vercelProject);
  url.searchParams.set("teamId", vercelTeam);
  const project = await read("Vercel", "VERCEL_TOKEN", url);
  if (project.id !== vercelProject || project.accountId !== vercelTeam || project.name !== "citysight")
    throw new Error("Vercel project identity mismatch");
  const linked = project.link?.type === "github" && project.link?.org?.toLowerCase() === "kr4sx" &&
    project.link?.repo?.toLowerCase() === "citysight";
  console.log("Vercel target verified. Expected GitHub repository linked:", linked);
}

for (const check of [supabase, vercel]) {
  try { await check(); }
  catch (error) {
    // Only allow locally generated diagnostics. Provider bodies never enter messages.
    const safe = /^(Supabase|Vercel) (management binding absent|HTTP \d{3}|project identity mismatch|migration ledger unavailable)$/;
    console.error(safe.test(error?.message) ? error.message : check.name + " provider request failed");
    process.exitCode = 1;
  }
}
