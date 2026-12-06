import { Request, Response } from "express";
import User from "../models/user";

// GET user by ID. Returns only public fields: any signed-in user can call it,
// and user ids appear in every event, so emails must not leak through here.
export const getUserById = async (req: Request, res: Response) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ _id: String(user._id), name: user.name, isGuest: !!user.isGuest });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};
