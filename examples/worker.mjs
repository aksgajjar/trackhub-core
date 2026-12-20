import { summarizeShipment } from "trackhub-core";
import { scenario } from "./scenarios.mjs";
export default {
  fetch() {
    return Response.json(summarizeShipment(scenario()));
  },
};
