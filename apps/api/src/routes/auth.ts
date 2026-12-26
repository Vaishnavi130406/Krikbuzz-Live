import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { requireAuth } from "../middleware/auth.js";
import { awardFanAchievements } from "../services/achievements.js";

const router = Router();

const signupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128)
});

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128)
});

function createToken(user: {
  id: string;
  role: "fan" | "admin";
}) {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET is not configured.");
  }

  return jwt.sign(
    { role: user.role },
    secret,
    {
      subject: user.id,
      expiresIn: "1d"
    }
  );
}

router.post("/signup", async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid signup details."
    });
  }

  const name = parsed.data.name;
  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  try {
    const passwordHash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id, name, email, role`,
      [name, email, passwordHash]
    );

    const user = result.rows[0];

    return res.status(201).json({
      token: createToken(user),
      user
    });
  } catch (error: unknown) {
    const databaseError = error as { code?: string };

    if (databaseError.code === "23505") {
      return res.status(409).json({
        error: "An account with this email already exists."
      });
    }

    console.error("Signup failed:", error);
    return res.status(500).json({
      error: "Signup failed."
    });
  }
});

router.post("/login", async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid login details."
    });
  }

  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;

  try {
    const result = await pool.query(
      `SELECT id, name, email, password_hash, role
       FROM users
       WHERE email = $1`,
      [email]
    );

    const user = result.rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(401).json({
        error: "Invalid email or password."
      });
    }

    return res.status(200).json({
      token: createToken(user),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    console.error("Login failed:", error);
    return res.status(500).json({
      error: "Login failed."
    });
  }
});

router.get("/me", requireAuth, async (req, res) => {
  if (!req.authUser) {
    return res.status(401).json({ error: "Authentication required." });
  }

  try {
    const achievements = await awardFanAchievements(req.authUser.id);

    return res.status(200).json({
      user: {
        ...req.authUser,
        achievements
      }
    });
  } catch (error) {
    console.error("Profile retrieval failed:", error);
    return res.status(500).json({
      error: "Unable to retrieve profile."
    });
  }
});

export default router;
