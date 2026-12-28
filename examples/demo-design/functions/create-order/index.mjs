// create-order: the code AWS runs for each event (Node.js 24, an ES module). Write yours here.
// For dependencies, add a package.json to this folder and run `npm install`: the whole folder is deployed.
//
// What it talks to, in process.env:
//   EVENT_SOURCE: its own name: the `Source` of the events it publishes
//   ORDERS_BUS: orders-bus
//   ORDERS_TABLE: orders, by its key `id`
//   ORDER_EVENTS_TOPIC_ARN: order-events
//   PRICE_ORDER_FUNCTION: price-order
//   RECEIPTS_BUCKET: receipts

export const handler = async (event) => {
  return { statusCode: 501, body: JSON.stringify({ message: "create-order isn't written yet" }) };
};
