import * as z from 'zod';
import type { Principal } from '../principal';

const ULID = '[0-9A-HJKMNP-TV-Z]{26}';
const PRINCIPAL = new RegExp(
  `^(local-desktop|system|device:dev_${ULID}|host:hst_(local|${ULID})|webhook:aut_${ULID}|agent:agt_${ULID})$`,
);

export const PrincipalSchema = z
  .string()
  .regex(PRINCIPAL)
  .transform((value) => value as Principal);
