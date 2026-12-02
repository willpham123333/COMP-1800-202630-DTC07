// Named imports bring in the shared database, Firestore helpers, and learning functions.
import { db } from "./firebaseAPI.js";
import { collection, getDocs } from "firebase/firestore";
import { requireUser, readLessonTaskCounts } from "./learning.js";

// This async callback runs after Firebase confirms the user is signed in.
// requireUser supplies the signed-in user, but this page does not need that parameter.
// await pauses this callback until Firestore returns the skills query results.
requireUser(async function() {
  const message = document.getElementById("skills-message");
  try {
    const [snapshots, lessonTaskCounts] = await Promise.all([
      getDocs(collection(db, "skills")),
      readLessonTaskCounts()
    ]);
    const template = document.getElementById("skill-template");
    const container = document.getElementById("skills-list");
    container.innerHTML = "";
    // This synchronous callback runs once per skill document in the query result.
    // snapshot.data() gives the fields, and snapshot.id is the ID used in the lesson link.
    snapshots.forEach(function(snapshot) {
      const skill = snapshot.data();
      const card = template.content.cloneNode(true);
      card.querySelector(".card-title").textContent = skill.name;
      card.querySelector(".card-text").textContent = skill.description;
      card.querySelector(".task-count").textContent = (lessonTaskCounts.get(skill.LessonId) ?? 0) + " tasks";
      card.querySelector("a").href = "lesson.html?docID=" + snapshot.id;
      container.appendChild(card);
    });
    message.textContent = "Choose a skill to start or resume your saved progress.";
    if (snapshots.empty) message.textContent = "No skills are available yet.";
  } catch (error) {
    message.textContent = "Could not load skills. Please refresh to try again.";
    console.error(error);
  }
});
