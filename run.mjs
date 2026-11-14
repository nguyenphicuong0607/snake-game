import { simulate } from "./snake.mjs";

const result = simulate({
  width: 6,
  height: 6,
  foodBudget: 35, // Đổi thành 12 để thử mức khó hơn.
  seed: 42,
});

console.log("Kết quả:", result.outcome);
console.log("Chiều dài:", result.state.snake.length, "/ 36");
console.log("Số bước:", result.state.moves);
console.log("Số lượt dùng từng chế độ:", result.modes);