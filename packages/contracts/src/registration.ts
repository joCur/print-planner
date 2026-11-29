import { z } from "zod";

export const registrationResponseSchema = z.object({
  enabled: z.boolean(),
});

export type RegistrationResponse = z.infer<typeof registrationResponseSchema>;
