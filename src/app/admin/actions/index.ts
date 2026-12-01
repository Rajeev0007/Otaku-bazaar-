// Admin server actions, one file per area. Pages import from "@/app/admin/actions".
export type { AdminResult } from "@/server/admin/guard";
export * from "./catalog";
export * from "./content";
export * from "./settings";
export * from "./staff";
export * from "./customers";
export * from "./orders";
export * from "./marketing";
