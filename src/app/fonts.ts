import { Geist } from "next/font/google";

const sans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const fontClassName = sans.variable;
