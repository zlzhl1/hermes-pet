export function videoPetPress(previous: number | undefined, now: number) {
  const sling = previous !== undefined && now - previous >= 0 && now - previous < 200
  return { sling, next: sling ? undefined : now }
}
