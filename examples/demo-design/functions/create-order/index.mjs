// create-order: the code AWS runs for each event (Node.js 22, an ES module). Write yours here.
// For dependencies, add a package.json to this folder and run `npm install`: the whole folder is deployed.
//
// What it talks to, in process.env:
//   EVENT_SOURCE: its own name: the `Source` of the events it publishes
//   ORDERS_BUS: orders-bus
//   ORDERS_TABLE: orders
//   ORDER_EVENTS_TOPIC_ARN: order-events
//   PRICE_ORDER_FUNCTION: price-order
//   RECEIPTS_BUCKET: receipts

export const handler = async (event) => {
  console.log(JSON.stringify(event));
  return { statusCode: 200, body: JSON.stringify({ ok: true }) };
};
