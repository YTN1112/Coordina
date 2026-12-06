import mongoose from "mongoose";
import type { RequestHandler } from "express";

/**
 * Serverless-safe MongoDB connection.
 *
 * On Vercel one function instance serves many requests, so the connection
 * promise is cached on `globalThis` and every caller awaits the same promise
 * instead of opening a new connection per request.
 *
 * This module never calls `process.exit`: it throws, and the caller decides
 * what to do (the local dev server exits; a serverless request gets a 503).
 */
type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

const globalWithCache = globalThis as typeof globalThis & {
  __coordinaMongoose?: MongooseCache;
};

const cache: MongooseCache =
  globalWithCache.__coordinaMongoose ??
  (globalWithCache.__coordinaMongoose = { conn: null, promise: null });

const connectDB = async (): Promise<typeof mongoose> => {
  // readyState 1 = connected. Otherwise reuse the pending promise or start one.
  if (cache.conn && mongoose.connection.readyState === 1) {
    return cache.conn;
  }

  if (!cache.promise) {
    const mongoUri = process.env.MONGO_URI;
    if (!mongoUri) {
      throw new Error("MONGO_URI environment variable is not defined");
    }

    cache.promise = mongoose
      .connect(mongoUri, {
        // Fail fast instead of hanging a request for 30s when the DB is unreachable.
        serverSelectionTimeoutMS: 10_000,
      })
      .then((m) => {
        console.log(`MongoDB Connected: ${m.connection.host}`);
        cache.conn = m;
        return m;
      })
      .catch((error) => {
        // Let the next request retry instead of caching the failure forever.
        cache.promise = null;
        cache.conn = null;
        throw error;
      });
  }

  return cache.promise;
};

/**
 * Express middleware: wait for the cached connection before the route runs,
 * so no query is issued before the connection is ready.
 */
export const ensureDbConnection: RequestHandler = async (_req, res, next) => {
  try {
    await connectDB();
  } catch (error) {
    console.error(`MongoDB Connection Error: ${(error as Error).message}`);
    res.status(503).json({ error: "Database unavailable" });
    return;
  }
  next();
};

export default connectDB;
