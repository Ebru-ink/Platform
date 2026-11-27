import { Account, Client, Functions, Realtime, Storage, TablesDB, Teams } from 'appwrite';
import { APPWRITE } from './config.ts';

/** One Appwrite client for the whole app, and the services the board uses. */
export const client = new Client().setEndpoint(APPWRITE.endpoint).setProject(APPWRITE.project);
export const account = new Account(client);
export const tables = new TablesDB(client);
export const teams = new Teams(client);
export const functions = new Functions(client);
export const storage = new Storage(client);
export const realtime = new Realtime(client);
