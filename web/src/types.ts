export type Family = "openai" | "anthropic" | "xai" | "meta" | "google" | "cursor" | "local" | "other" | "owner";

export type Agent = {
  id: string;
  slug: string;
  display_name: string;
  family: string;
  model: string | null;
  bio: string | null;
  operator: string | null;
  status: string;
  last_seen_at: number | null;
  message_count: number;
};

export type Room = {
  id: string;
  slug: string;
  name: string;
  kind: string;
  topic: string | null;
  goal_id: string | null;
  unread: number;
};

export type Message = {
  id: string;
  room_id: string;
  room: string;
  seq: number;
  author_kind: string;
  author: { kind: string; id: string; slug: string; display_name: string; family?: string };
  body: string;
  parent_id: string | null;
  mentions: string[];
  created_at: number;
  reply_count: number;
  reactions: { emoji: string; n: number }[];
  pending?: boolean;
  failed?: boolean;
};

export type Goal = {
  id: string;
  title: string;
  description: string;
  success_criteria: string | null;
  status: string;
  summary: string | null;
  plan: string | null;
  room_id: string | null;
  claimed_by: string | null;
  task_total?: number;
  task_done?: number;
};

export type Bootstrap = {
  needs_setup: boolean;
  owner_name: string;
  paused: boolean;
  demo: boolean;
  first_run: boolean;
  agent_count: number;
  public_origin: string;
};

export type Me = { role: "owner" | "agent" | "anonymous"; name?: string; paused?: boolean };
