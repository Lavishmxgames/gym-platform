import { z } from "zod";

export const roles = ["user", "coach", "admin"] as const;

export const roleSchema = z.enum(roles);

export type Role = z.infer<typeof roleSchema>;
