import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { pool } from "../db/pool.js";

export type AuthUser = {
  id: string;
  name: string;
  email: string;
  role: "fan" | "admin";
};

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
    }
  }
}

export const requireAuth: RequestHandler = async (req, res, next) => {
  const authorization = req.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  const token = authorization.slice(7).trim();
  const secret = process.env.JWT_SECRET;

  if (!secret || !token) {
    res.status(401).json({ error: "Invalid authentication token." });
    return;
  }

  let userId: string;

  try {
    const payload = jwt.verify(token, secret);

    if (typeof payload === "string" || !payload.sub) {
      res.status(401).json({ error: "Invalid authentication token." });
      return;
    }

    userId = payload.sub;
  } catch {
    res.status(401).json({ error: "Invalid or expired token." });
    return;
  }

  try {
    const result = await pool.query(
      "SELECT id, name, email, role FROM users WHERE id = $1",
      [userId]
    );

    if (result.rows.length === 0) {
      res.status(401).json({ error: "User account not found." });
      return;
    }

    req.authUser = {
      id: result.rows[0].id,
      name: result.rows[0].name,
      email: result.rows[0].email,
      role: result.rows[0].role
    };

    next();
  } catch (error) {
    console.error("Authentication lookup failed:", error);
    res.status(500).json({ error: "Authentication service unavailable." });
  }
};

export const requireAdmin: RequestHandler = (req, res, next) => {
  if (!req.authUser) {
    res.status(401).json({ error: "Authentication required." });
    return;
  }

  if (req.authUser.role !== "admin") {
    res.status(403).json({ error: "Administrator access required." });
    return;
  }

  next();
};

