import { ValidationError } from "@elements/app";
import { Subject, isDay } from "./models";

/* The shape of a row id, as the database writes one: lower case, with
   nothing around it. */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Whether a value is the text of a row id. Any other value names no row,
 * and is refused before it reaches the database as a malformed id. The
 * value is not converted: an array, a number, an object and a text with
 * spaces or capitals are not ids.
 */
export function isId(text: unknown): text is string {
  return typeof text === "string" && ID.test(text);
}

/** The id, or a ValidationError that says what the id was for. */
export function checkedId(text: unknown, what: string): string {
  if (!isId(text)) {
    throw new ValidationError(`${what} needs an id, a UUID.`);
  }

  return text;
}

/**
 * An id that may be left out: undefined when nothing was given, null for
 * null or empty text, which is none, or the checked id.
 */
export function optionalId(text: unknown, what: string): string | null | undefined {
  if (text === undefined) {
    return undefined;
  }

  if (text === null || text === "") {
    return null;
  }

  return checkedId(text, what);
}

const KIND = /^[a-z][a-z0-9-]{0,39}$/;

/** The record a task is about, or a ValidationError that says what is wrong with it. */
export function checkedSubject(subject: Subject): Subject {
  if (typeof subject?.kind !== "string" || !KIND.test(subject.kind)) {
    throw new ValidationError("A record's kind is a lower case word such as deal.");
  }

  return { kind: subject.kind, id: checkedId(subject.id, "The record a task is about") };
}

/** The day, or a ValidationError that names the field. */
export function checkedDay(text: unknown, what: string): string {
  if (!isDay(text)) {
    throw new ValidationError(`${what} must be a day such as 2026-12-21.`);
  }

  return text;
}

/** A day that may be left out: null, or the checked day. */
export function optionalDay(text: string | null, what: string): string | null {
  if (text === null || text === "") {
    return null;
  }

  return checkedDay(text, what);
}

/** What a person typed in an optional text field, or null when it was left empty. */
export function typed(text: string | null | undefined): string | null {
  const trimmed = (text ?? "").trim();

  return trimmed === "" ? null : trimmed;
}

/** An hourly rate in whole cents that may be left out. */
export function checkedRate(cents: number | null): number | null {
  if (cents === null) {
    return null;
  }

  if (!Number.isInteger(cents) || cents < 0) {
    throw new ValidationError("A rate must be a whole number of cents, zero or more.");
  }

  return cents;
}
