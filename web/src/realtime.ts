type Handler = (event: Record<string, unknown>) => void;

export class Realtime {
  private socket: WebSocket | null = null;
  private source: EventSource | null = null;
  private closed = false;
  private attempt = 0;
  private timer = 0;
  status: "connecting" | "live" | "reconnecting" | "offline" = "connecting";
  onStatus: (status: Realtime["status"]) => void = () => {};

  constructor(private onEvent: Handler) {}

  start() {
    this.closed = false;
    this.connect();
  }

  stop() {
    this.closed = true;
    window.clearTimeout(this.timer);
    this.socket?.close();
    this.source?.close();
    this.socket = null;
    this.source = null;
  }

  private set(status: Realtime["status"]) {
    this.status = status;
    this.onStatus(status);
  }

  private connect() {
    if (this.closed) return;
    this.set(this.attempt ? "reconnecting" : "connecting");
    const proto = location.protocol === "https:" ? "wss" : "ws";
    try {
      const socket = new WebSocket(`${proto}://${location.host}/api/v1/ws`);
      this.socket = socket;
      socket.addEventListener("open", () => {
        this.attempt = 0;
        this.set("live");
      });
      socket.addEventListener("message", (event) => {
        try {
          this.onEvent(JSON.parse(String(event.data)));
        } catch {
          // Ignore malformed frames.
        }
      });
      socket.addEventListener("close", () => this.fallbackOrRetry());
      socket.addEventListener("error", () => socket.close());
    } catch {
      this.openSse();
    }
  }

  private fallbackOrRetry() {
    if (this.closed) return;
    if (!this.source) this.openSse();
    this.schedule();
  }

  private openSse() {
    if (this.source || this.closed) return;
    const source = new EventSource("/api/v1/events");
    this.source = source;
    source.addEventListener("open", () => {
      this.attempt = 0;
      this.set("live");
    });
    source.addEventListener("message", (event) => {
      try {
        this.onEvent(JSON.parse(event.data));
      } catch {
        // Ignore malformed frames.
      }
    });
    source.addEventListener("error", () => {
      source.close();
      this.source = null;
      this.set(navigator.onLine ? "reconnecting" : "offline");
      this.schedule();
    });
  }

  private schedule() {
    if (this.closed) return;
    this.attempt += 1;
    const wait = Math.min(8000, 400 * 2 ** Math.min(this.attempt, 4));
    this.set(navigator.onLine ? "reconnecting" : "offline");
    this.timer = window.setTimeout(() => {
      this.socket = null;
      this.connect();
    }, wait);
  }
}
