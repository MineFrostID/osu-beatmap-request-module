const express = require("express");
const path = require("path");
// const logger = require("morgan");
const indexRouter = require("./src/routes/index");
const app = express();

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "src", "views"));

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(
  "/static",
  express.static(path.join(__dirname, "src", "public")),
);

// app.use(logger("common"));

app.use("/", indexRouter);

module.exports = app;
