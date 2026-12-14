/** A web-only pet is unattended after three missing 20-second heartbeats. */
export class PetPageVisibility {
  private visible = false
  private updatedAt = 0
  report(visible: boolean, now = Date.now()): void {
    this.visible = visible
    this.updatedAt = now
  }
  deadline(now = Date.now()): number {
    return this.visible && now >= this.updatedAt && now - this.updatedAt < 60000 ? this.updatedAt + 60000 : 0
  }
  reset(): void {
    this.visible = false
    this.updatedAt = 0
  }
}
