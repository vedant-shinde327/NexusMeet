import mongoose, { Schema } from "mongoose";

const userSchema = new Schema({
  name: {
    type: String,
    required: true,
  },
  username: {
    type: String,
    required: true,
    unique: true,
  },
  password: {
    type: String,
    required: true,
  },
  token: { type: String, default: null, index: true },
  tokenExpiry: { type: Date, default: null },
});

const User = mongoose.model("User", userSchema);

export {User};