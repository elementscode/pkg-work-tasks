import { test, equal } from "@elements/app";
import {
  ProjectStatus,
  TaskStatus,
  addDays,
  clientName,
  daysBetween,
  dollarsText,
  entryCents,
  formatCents,
  formatHours,
  hoursText,
  initials,
  isDay,
  isPastDue,
  lastPage,
  listUrl,
  pageNumber,
  parseDollars,
  parseHours,
  projectStatusName,
  taskStatusName,
  userName,
  weekStart,
} from "./models";
import { ADA, HARBOR, NO_ID, task } from "./test-data";

test("models", () => {
  test("entryCents is the minutes at the hourly rate, rounded to the cent", () => {
    equal(entryCents(60, 15000), 15000);
    equal(entryCents(90, 15000), 22500);
    equal(entryCents(1, 30), 1);
    equal(entryCents(1, 29), 0);
    equal(entryCents(20, 10000), 3333);
    equal(entryCents(40, 10000), 6667);
    equal(entryCents(45, 0), 0);
  });

  test("formatHours writes hours with at most two decimals", () => {
    equal(formatHours(450), "7.5 h");
    equal(formatHours(60), "1 h");
    equal(formatHours(0), "0 h");
    equal(formatHours(50), "0.83 h");
    equal(formatHours(75), "1.25 h");
  });

  test("weekStart is the Monday of a day's week", () => {
    equal(weekStart("2026-12-21"), "2026-12-21");
    equal(weekStart("2026-12-23"), "2026-12-21");
    equal(weekStart("2026-12-27"), "2026-12-21");
    equal(weekStart("2026-12-28"), "2026-12-28");
    equal(weekStart("2027-01-01"), "2026-12-28");
  });

  test("addDays and daysBetween cross a month and a year", () => {
    equal(addDays("2026-12-28", 7), "2027-01-04");
    equal(addDays("2026-03-01", -1), "2026-02-28");
    equal(daysBetween("2026-11-21", "2026-12-23"), 32);
  });

  test("isDay takes a day that exists and nothing else", () => {
    equal(isDay("2026-12-21"), true);
    equal(isDay("2026-02-30"), false);
    equal(isDay("12/21/2026"), false);
    equal(isDay(undefined), false);
  });

  test("parseHours reads decimal hours and hours with minutes", () => {
    equal(parseHours("1.5"), 90);
    equal(parseHours("1:30"), 90);
    equal(parseHours(" 8 "), 480);
    equal(parseHours(".25"), 15);
    equal(parseHours("24"), 1440);
    equal(parseHours("24.5"), null);
    equal(parseHours("0"), null);
    equal(parseHours("-1"), null);
    equal(parseHours("two"), null);
    equal(parseHours(""), null);
    equal(hoursText(90), "1.5");

    for (const minutes of [1, 7, 50, 61, 1439, 1440]) {
      equal(parseHours(hoursText(minutes)), minutes);
    }
  });

  test("parseDollars and dollarsText go between a field and whole cents", () => {
    equal(parseDollars("150"), 15000);
    equal(parseDollars("$60,000"), 6000000);
    equal(parseDollars("150.5"), 15050);
    equal(parseDollars("-5"), null);
    equal(parseDollars("1.234"), null);
    equal(dollarsText(15000), "150");
    equal(dollarsText(15050), "150.50");
    equal(dollarsText(null), "");
  });

  test("formatCents writes money, and a whole amount for a budget", () => {
    equal(formatCents(4120050, "USD"), "$41,200.50");
    equal(formatCents(6000000, "USD", true), "$60,000");
  });

  test("a name that the app does not give is the start of the id", () => {
    equal(clientName([HARBOR], HARBOR.id), "Harbor Dental");
    equal(clientName([], HARBOR.id), "11111111");
    equal(userName([ADA], ADA.id), "Ada Park");
    equal(userName([], NO_ID), "00000000");
    equal(initials("Ada Park"), "AP");
    equal(initials("ada"), "A");
    equal(initials("Mary Jane van Dyke"), "MD");
  });

  test("the statuses have the names the pages show", () => {
    equal(Object.values(TaskStatus).map(taskStatusName), ["Todo", "Doing", "Done"]);
    equal(Object.values(ProjectStatus).map(projectStatusName), ["Active", "On hold", "Done"]);
  });

  test("a list's address has its filters and its page, and a page is a whole number from 1", () => {
    equal(listUrl("/w/tasks", {}), "/w/tasks");
    equal(listUrl("/w/tasks", { client: "", status: "on hold" }, 1), "/w/tasks?status=on%20hold");
    equal(listUrl("/w/tasks", { client: "a" }, 3), "/w/tasks?client=a&page=3");
    equal(["2", "2.9", "0", "-1", "x", ""].map(pageNumber), [2, 2, 1, 1, 1, 1]);
    equal(pageNumber(undefined), 1);
    equal([lastPage(0, 50), lastPage(50, 50), lastPage(51, 50)], [1, 1, 2]);
  });

  test("a task is past due when its day is before today and it is not done", () => {
    const due = { ...task(), dueOn: "2026-12-20" };

    equal(isPastDue(due, "2026-12-21"), true);
    equal(isPastDue(due, "2026-12-20"), false);
    equal(isPastDue({ ...due, status: TaskStatus.Done }, "2026-12-21"), false);
    equal(isPastDue({ ...due, dueOn: null }, "2026-12-21"), false);
  });
});
