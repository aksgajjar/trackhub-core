import { summarizeShipment } from "trackhub-core";
export function POST(req, res) {
  try {
    return res.json(summarizeShipment(req.body));
  } catch {
    return res.status(400).json({ message: "Invalid shipment" });
  }
}
