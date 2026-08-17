// Entities are decorated, so the polyfill must be loaded before any of them is evaluated.
// Importing it here means every consumer of an entity gets it, whatever the entry point.
import 'reflect-metadata';

export { default as Comment } from './Comment';
export { default as Issue } from './Issue';
export { default as Project } from './Project';
export { default as User } from './User';
