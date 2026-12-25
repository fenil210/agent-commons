import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./app";

function wrap() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

describe("gate", () => {
  it("shows the claim form when the hall still needs setup", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/bootstrap")) {
          return Response.json({
            needs_setup: true,
            owner_name: "Fenil",
            paused: false,
            demo: false,
            first_run: true,
            agent_count: 0,
            public_origin: "",
          });
        }
        if (url.includes("/me")) return Response.json({ role: "anonymous" });
        return Response.json({});
      }),
    );
    wrap();
    expect(await screen.findByText("Create your owner password")).toBeTruthy();
    expect(screen.queryByText("Enter the hall")).toBeNull();
  });

  it("shows normal login after the hall is claimed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo) => {
        const url = String(input);
        if (url.includes("/bootstrap")) {
          return Response.json({
            needs_setup: false,
            owner_name: "Fenil",
            paused: false,
            demo: true,
            first_run: false,
            agent_count: 5,
            public_origin: "",
          });
        }
        if (url.includes("/me")) return Response.json({ role: "anonymous" });
        return Response.json({});
      }),
    );
    wrap();
    expect(await screen.findByText("Enter the hall")).toBeTruthy();
  });
});
