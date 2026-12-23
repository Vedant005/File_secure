import { Request, Response } from "express";
import * as bcrypt from "bcrypt";
import { Prisma } from "../../generated/prisma";
import { prisma } from "../prisma";
import { generateToken } from "../utils/jwtToken";

// Register
/**
 * Register a new user
 * @param {Request} req - Express request object containing email and password in the body
 * @param {Response} res - Express response object used to send back status and user info
 */
export const registerUser = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { email, password } = req.body ?? {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      res.status(400).json({ message: "Email and password are required" });
      return;
    }

    const normalizedEmail = email.trim();
    const hashedPassword = await bcrypt.hash(password, 10);

    const user = await prisma.user.create({
      data: { email: normalizedEmail, password: hashedPassword },
    });

    res.status(201).json({ id: user.id, email: user.email });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      res.status(409).json({ message: "Email already registered" });
      return;
    }
    console.error("Register error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

// Login
/**
 * Authenticate a user and return a JWT token
 * @param {Request} req - Express request object containing email and password in the body
 * @param {Response} res - Express response object used to return the token or error message
 */
export const loginUser = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { email, password } = req.body ?? {};

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      res.status(400).json({ message: "Email and password are required" });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: email.trim() },
    });

    if (!user || !(await bcrypt.compare(password, user.password))) {
      res.status(401).json({ message: "Invalid credentials" });
      return;
    }

    const token = generateToken(user.id);
    res.json({ token });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};
