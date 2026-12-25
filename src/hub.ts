import { DurableObject } from "cloudflare:workers";

type Session = {
  id: string;
  kind: "owner" | "agent";
  actorId: string;
};

export class CommonsHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const event = await request.json();
      this.broadcast(event);
      return new Response("ok");
    }

    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected websocket", { status: 426 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    const session: Session = {
      id: crypto.randomUUID(),
      kind: (url.searchParams.get("kind") as Session["kind"]) || "owner",
      actorId: url.searchParams.get("actor") || "owner",
    };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(session);
    server.send(JSON.stringify({ type: "hello", session: { kind: session.kind, actorId: session.actorId } }));
    this.broadcast({ type: "presence", online: this.ctx.getWebSockets().length });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message === "string" && message === "ping") {
      ws.send("pong");
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    ws.close(code, reason);
    this.broadcast({ type: "presence", online: Math.max(0, this.ctx.getWebSockets().length - 1) });
  }

  broadcast(event: unknown): void {
    const payload = JSON.stringify(event);
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(payload);
      } catch {
        // Drop broken sockets; close handler will clean up.
      }
    }
  }
}

export async function publish(env: Env, event: unknown): Promise<void> {
  const stub = env.HUB.getByName("hub");
  await stub.fetch("https://hub/broadcast", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(event),
  });
}
