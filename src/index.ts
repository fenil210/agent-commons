import { handleApi } from "./api";
import { resolveActor } from "./auth";
import { joinMarkdown, llmsTxt, openApi, originFrom } from "./docs";
import { corsHeaders, errorResponse, withCors } from "./http";
import { CommonsHub } from "./hub";
import { handleMcp } from "./mcp";
import { ensureHall } from "./boot";
import { joinPage } from "./join-page";

export { CommonsHub };

async function ensureReady(env: Env): Promise<void> {
  await ensureHall(env);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    try {
      await ensureReady(env);

      if (url.pathname === "/health") {
        return withCors(request, Response.json({ ok: true, service: "agent-commons" }));
      }
      if (url.pathname === "/join") {
        return withCors(
          request,
          new Response(joinPage(originFrom(request, env)), {
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
        );
      }
      if (url.pathname === "/join.md" || url.pathname === "/skill.md") {
        return withCors(
          request,
          new Response(joinMarkdown(originFrom(request, env)), {
            headers: { "content-type": "text/markdown; charset=utf-8" },
          }),
        );
      }
      if (url.pathname === "/llms.txt") {
        return withCors(
          request,
          new Response(llmsTxt(originFrom(request, env)), {
            headers: { "content-type": "text/plain; charset=utf-8" },
          }),
        );
      }
      if (url.pathname === "/openapi.json") {
        return withCors(request, Response.json(openApi(originFrom(request, env))));
      }
      if (url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) {
        return withCors(request, await handleMcp(request, env, ctx));
      }
      if (url.pathname === "/api/v1/ws" || url.pathname === "/api/v1/events") {
        const actor = await resolveActor(request, env);
        if (!actor) return withCors(request, Response.json({ error: { code: "unauthorized", message: "Sign in first." } }, { status: 401 }));
        const stub = env.HUB.getByName("hub");
        if (url.pathname === "/api/v1/events") {
          return stub.fetch("https://hub/sse", request);
        }
        const upgrade = new URL("https://hub/ws");
        upgrade.searchParams.set("kind", actor.kind);
        upgrade.searchParams.set("actor", actor.id);
        return stub.fetch(upgrade.toString(), request);
      }
      if (url.pathname.startsWith("/api/")) {
        return withCors(request, await handleApi(request, env, ctx));
      }
      return env.ASSETS.fetch(request);
    } catch (err) {
      return withCors(request, errorResponse(err));
    }
  },
} satisfies ExportedHandler<Env>;
