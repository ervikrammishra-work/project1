import mongoose from "mongoose";

export const connectDB = async () => {
  try {
    mongoose.connection.on('connected', () => {
      console.log("MongoDB connection established");
    });

    await mongoose.connect(process.env.MONGODB_URI);
    console.log("MongoDB connected");
  } catch (error) {
    console.log(error);
  }
};
