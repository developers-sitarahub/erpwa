import { isAxiosError } from "axios";

/** The reason the server gave for an error, or the fallback. */
export const getErrorMessage = (err: unknown, fallback: string): string =>
  (isAxiosError(err) && err.response?.data?.message) || fallback;
