// Home Assistant notifications through the Supervisor API (add-on has homeassistant_api: true).
export async function notify(service: string, title: string, message: string): Promise<boolean> {
  const token = process.env["SUPERVISOR_TOKEN"];
  if (!token || !service) {
    console.log(`[notify skipped] ${title}: ${message}`);
    return false;
  }
  const res = await fetch(`http://supervisor/core/api/services/notify/${service}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ title, message }),
  });
  if (!res.ok) console.error("HA notify failed", res.status, await res.text());
  return res.ok;
}
