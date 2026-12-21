/** ImmichFrame's AssetRequestedNotification, POSTed to General.Webhook. Fire and forget. */
export function sendAssetRequested(webhook: string | null, assetId: string, clientIdentifier: string, fetchImpl: typeof fetch = fetch): void {
  if (!webhook?.trim()) return
  const body = { Name: 'AssetRequestedNotification', ClientIdentifier: clientIdentifier, DateTime: new Date().toISOString(), RequestedAssetId: assetId }
  fetchImpl(webhook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) })
    .then((r) => r.body?.cancel())
    .catch((e) => console.error(`Webhook failed: ${(e as Error).message}`))
}
