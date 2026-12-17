// price-order: the code AWS runs for each event (Node.js 22, an ES module). Write yours here.
// For dependencies, add a package.json to this folder and run `npm install`: the whole folder is deployed.
//
// What it talks to, in process.env:
//   ORDERS_TABLE: orders

export const handler = async (event) => {
  console.log(JSON.stringify(event));
};
