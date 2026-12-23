import * as express from "express";
import { loginUser, registerUser } from "../controller/auth";

const router = express.Router();

// auth routes

router.post("/register", registerUser);
router.post("/login", loginUser);

export default router;
