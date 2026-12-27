import { z } from 'zod';

/*
 * These schemas check data at run time and also create the TypeScript types,
 * much like Pydantic models. TypeScript types alone disappear when the program
 * runs, so they cannot stop bad input from the network.
 */

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(254));

export const signUpSchema = z.object({
  email,
  displayName: z
    .string()
    .trim()
    .min(1, 'Enter the name other people will see.')
    .max(40, 'Use a name of 40 characters or fewer.'),
  password: z
    .string()
    .min(10, 'Use a password of at least 10 characters.')
    .max(128, 'Use a password of 128 characters or fewer.'),
});

export const logInSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password.').max(128, 'That password is too long.'),
});

export type SignUpInput = z.input<typeof signUpSchema>;
export type LogInInput = z.input<typeof logInSchema>;

/** The logged-in person, as the browser sees them. */
export interface User {
  id: string;
  email: string;
  displayName: string;
}
