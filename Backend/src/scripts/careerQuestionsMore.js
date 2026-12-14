// More technical questions for the five domain tests, so each bank holds at
// least 80 and a paper of 10 is a fresh random pick for every student (asked
// for when students started being imported with their internship domain):
//   aiml        AI/ML Developer
//   python      Python Developer
//   frontend    Frontend Developer (React.js)
//   fullstack   MERN Stack Developer
//   datascience Data Scientist / Data Analyst
//
// careerQuestions.js merges these into the starter bank for a new database; on
// a database that already has its banks, utils/careersFirstRun.js adds them
// once on startup (questions already in the bank are skipped).
//
// Same shape as careerQuestions.js: [question, [four options], index of the
// correct option]. Each question below is written with its correct option
// first; spread() then moves it to a varying position so the admin's Question
// bank doesn't show every answer as option A. (Candidates get the options
// shuffled anyway.)

const spread = (rows) =>
  rows.map(([text, options, correct], i) => {
    const at = i % 4;
    const rest = options.filter((_, n) => n !== correct);
    rest.splice(at, 0, options[correct]);
    return [text, rest, at];
  });

const aiml = spread([
  ["What is the main difference between classification and regression?", ["Classification predicts a category; regression predicts a continuous number", "Classification needs no labels; regression does", "Regression is only used for images", "There is no difference"], 0],
  ["What is underfitting?", ["The model is too simple to capture the pattern, so it does poorly even on the training data", "The model memorises the training data", "The model trains for too long", "The test set is too small"], 0],
  ["What does the bias–variance trade-off describe?", ["Balancing a model that is too simple (high bias) against one that is too sensitive to the training data (high variance)", "Choosing between a CPU and a GPU", "Choosing between Python and R", "Balancing training speed against memory use"], 0],
  ["What is a hyperparameter?", ["A setting chosen before training, such as the learning rate or the number of trees", "A weight the model learns from the data", "The model's prediction", "A column in the dataset"], 0],
  ["What do grid search and random search do?", ["Try different hyperparameter values to find ones that work well", "Search the dataset for missing values", "Find the nearest neighbours of a point", "Search the internet for training data"], 0],
  ["What is dropout in a neural network?", ["Randomly switching off some neurons during training to reduce overfitting", "Removing rows that have missing values", "Stopping training when the loss rises", "Deleting the output layer"], 0],
  ["What is early stopping?", ["Ending training when performance on the validation set stops improving", "Training for exactly one epoch", "Stopping the model from making predictions", "Skipping the test set"], 0],
  ["What is the batch size when training a neural network?", ["The number of training examples used for one update of the weights", "The number of layers in the network", "The number of epochs", "The size of the test set"], 0],
  ["What is backpropagation?", ["The method that works out how much each weight contributed to the error, so gradient descent can adjust it", "Running the model on the test set", "Collecting more training data", "Removing layers from a network"], 0],
  ["Which activation function is usually used in the output layer for multi-class classification?", ["Softmax", "ReLU", "Linear (no activation)", "Step function"], 0],
  ["What does the softmax function output?", ["A probability for each class, all adding up to 1", "A single 0 or 1", "Only negative numbers", "The input unchanged"], 0],
  ["Which loss function is commonly used for classification problems?", ["Cross-entropy (log loss)", "Mean absolute percentage error", "R² score", "Euclidean distance"], 0],
  ["In a convolutional neural network (CNN), what does a convolutional layer do?", ["Slides small filters over the image to detect features such as edges and shapes", "Sorts the pixels by brightness", "Converts the image into text", "Removes the colours from the image"], 0],
  ["What does a max-pooling layer do in a CNN?", ["Shrinks each feature map by keeping the largest value in each small window", "Adds extra pixels around the image", "Normalises the class labels", "Shuffles the pixels randomly"], 0],
  ["Before transformers became common, which kind of network was designed for sequences such as sentences or time series?", ["Recurrent neural networks (RNNs and LSTMs)", "K-means clustering", "Decision trees", "Naive Bayes"], 0],
  ["What is the key idea behind the transformer architecture used in modern language models?", ["Attention, which lets each token weigh how relevant every other token is to it", "Stacking many decision trees", "Using only convolutional filters", "Clustering words into groups"], 0],
  ["What is a word embedding?", ["A list of numbers that represents a word, so that words with similar meanings get similar vectors", "A word's dictionary definition", "A spelling correction", "A compressed text file"], 0],
  ["What are stop words in NLP?", ["Very common words such as \"the\" and \"is\" that are often removed before analysis", "Words that end a sentence", "Offensive words", "Words that are not in the dictionary"], 0],
  ["What do stemming and lemmatisation do?", ["Reduce words to a base form, for example \"running\" to \"run\"", "Translate text into another language", "Count the sentences in a text", "Remove all numbers from a text"], 0],
  ["When using a large language model, what is a prompt?", ["The input text given to the model", "The model's learned weights", "The full training dataset", "The GPU the model runs on"], 0],
  ["What is a \"hallucination\" in a large language model?", ["A confident answer that is wrong or made up", "A very slow response", "A refusal to answer", "An image the model draws"], 0],
  ["What does fine-tuning a pre-trained model mean?", ["Training it further on a smaller dataset for a specific task", "Building a new model from scratch", "Deleting some of its layers", "Making it run faster on a CPU"], 0],
  ["Which question does precision answer?", ["Of everything the model predicted as positive, how much was actually positive?", "Of all the actual positives, how many did the model find?", "How many predictions were right overall?", "How fast does the model make predictions?"], 0],
  ["What is the F1 score?", ["The harmonic mean of precision and recall", "The average of accuracy and loss", "The number of false positives", "The importance of the first feature"], 0],
  ["What does a ROC-AUC score of 0.5 suggest about a classifier?", ["It separates the classes no better than random guessing", "It is perfect", "It is better than any other model", "It only works for regression"], 0],
  ["In reinforcement learning, what does the agent do?", ["Takes actions in an environment to collect as much reward as possible", "Labels the training data", "Cleans the dataset", "Splits the data into training and test sets"], 0],
  ["Which technique reduces the number of features by finding new axes that keep as much of the variance as possible?", ["PCA (principal component analysis)", "K-nearest neighbours", "Logistic regression", "Random forest"], 0],
  ["What is ensemble learning?", ["Combining several models to get better predictions than any one of them alone", "Training one very large model", "Using only one feature", "Training on the test set"], 0],
  ["How does boosting (for example XGBoost or AdaBoost) build its models?", ["One after another, each one focusing on the mistakes of the previous ones", "All at the same time, independently of each other", "By clustering the data first", "By deleting the weakest features"], 0],
  ["What is data augmentation, for example with images?", ["Creating extra training examples by flipping, rotating or cropping existing ones", "Deleting blurry images", "Labelling images by hand", "Compressing images to save space"], 0],
  ["What is data leakage?", ["Information that wouldn't be available at prediction time (such as test data or future values) sneaks into training and makes results look better than they are", "Data being stolen by hackers", "Rows lost when saving a file", "Training with too little data"], 0],
  ["Why are GPUs widely used for deep learning?", ["They do many matrix calculations in parallel very quickly", "They have more disk storage", "They are needed to open CSV files", "They make every model more accurate by themselves"], 0],
  ["What does scikit-learn's StandardScaler do to each feature?", ["Rescales it to a mean of 0 and a standard deviation of 1", "Removes its outliers", "Turns its text into numbers", "Splits it into training and test parts"], 0],
  ["Why should a scaler be fitted on the training data only, and not on the whole dataset?", ["So no information from the test data leaks into training", "Because it runs faster", "Because test data has no numbers", "It makes no difference"], 0],
  ["What does this code print?\nimport numpy as np\nprint(np.array([1, 2, 3]).shape)", ["(3,)", "(1, 3)", "3", "(3, 1)"], 0],
  ["What does this code print?\nimport numpy as np\nprint(np.dot([1, 2], [3, 4]))", ["11", "[3, 8]", "10", "[4, 6]"], 0],
  ["A model scores 99% accuracy on its training data but only 60% on the test data. What is most likely happening?", ["Overfitting", "Underfitting", "The model is working perfectly", "The data has no labels"], 0],
  ["In k-nearest neighbours, what usually happens when k is made very large?", ["Predictions become very smooth and can miss local patterns (underfitting)", "The model always overfits", "Training becomes impossible", "It turns into a neural network"], 0],
  ["What is generative AI?", ["Models that create new content such as text, images or code", "Models that can only sort data", "Hand-written rule systems", "Databases that store AI results"], 0],
  ["What does inference mean for a trained model?", ["Using the model to make predictions on new data", "Training the model again", "Collecting labels for the data", "Choosing the hyperparameters"], 0],
  ["Which of these is an example of unsupervised learning?", ["Reducing the number of features with PCA", "Predicting house prices from past sales with known prices", "Detecting spam using emails already marked as spam or not", "Predicting exam marks from hours studied, using past results"], 0],
]);

const python = spread([
  ["What does print(\"Python\"[1:4]) print?", ["yth", "Pyt", "ytho", "Pyth"], 0],
  ["What does print(\"banana\".replace(\"a\", \"o\")) print?", ["bonono", "bonana", "banano", "banana"], 0],
  ["What does print(\"  hi  \".strip()) print?", ["hi (with no spaces around it)", "  hi (spaces kept on the left)", "hi   (spaces kept on the right)", "  hi   (unchanged)"], 0],
  ["What does print(\"data science\".find(\"s\")) print?", ["5", "4", "6", "-1"], 0],
  ["What does print(\"a\" in \"cat\") print?", ["True", "False", "1", "It raises an error"], 0],
  ["What does print(len([1, [2, 3], 4])) print?", ["3", "4", "2", "It raises an error"], 0],
  ["What does this code print?\nnums = [1, 2, 3]\nnums.append([4, 5])\nprint(len(nums))", ["4", "5", "3", "It raises an error"], 0],
  ["What does this code print?\nnums = [1, 2, 3]\nnums.extend([4, 5])\nprint(len(nums))", ["5", "4", "3", "2"], 0],
  ["What does print([1, 2, 3, 4, 5][1:3]) print?", ["[2, 3]", "[1, 2, 3]", "[2, 3, 4]", "[1, 2]"], 0],
  ["What does print([1, 2, 3][::-1]) print?", ["[3, 2, 1]", "[1, 2, 3]", "[3]", "It raises an error"], 0],
  ["What does this code print?\nx = [1, 2, 3]\nx.pop()\nprint(x)", ["[1, 2]", "[2, 3]", "[1, 2, 3]", "3"], 0],
  ["What does print(max([4, 9, 2])) print?", ["9", "4", "2", "[9]"], 0],
  ["What does print(sum(range(1, 5))) print?", ["10", "15", "5", "4"], 0],
  ["What does print(sorted(\"cab\")) print?", ["['a', 'b', 'c']", "abc", "['c', 'a', 'b']", "('a', 'b', 'c')"], 0],
  ["What does this code print?\nd = {\"a\": 1, \"b\": 2}\nprint(list(d.keys()))", ["['a', 'b']", "[1, 2]", "[('a', 1), ('b', 2)]", "{'a', 'b'}"], 0],
  ["What does this code print?\nd = {\"a\": 1}\nd[\"a\"] = 5\nprint(d)", ["{'a': 5}", "{'a': 1}", "{'a': 1, 'a': 5}", "It raises an error"], 0],
  ["What does this code print?\nfor k, v in {\"x\": 1, \"y\": 2}.items():\n    print(k, v, end=\" \")", ["x 1 y 2", "x y", "1 2", "('x', 1) ('y', 2)"], 0],
  ["Which of these creates an empty set in Python?", ["set()", "{}", "[]", "()"], 0],
  ["What does print({1, 2, 3} & {2, 3, 4}) print?", ["{2, 3}", "{1, 2, 3, 4}", "{1, 4}", "set()"], 0],
  ["What does print((1, 2) + (3,)) print?", ["(1, 2, 3)", "(1, 2, (3,))", "[1, 2, 3]", "It raises an error"], 0],
  ["What happens when Python runs t = (1, 2) and then t[0] = 5?", ["A TypeError, because a tuple can't be changed", "t becomes (5, 2)", "t becomes (1, 5)", "Nothing happens"], 0],
  ["What does print(list(zip([1, 2], [\"a\", \"b\"]))) print?", ["[(1, 'a'), (2, 'b')]", "[1, 2, 'a', 'b']", "{1: 'a', 2: 'b'}", "[[1, 2], ['a', 'b']]"], 0],
  ["What does this code print?\nfor i, ch in enumerate(\"ab\"):\n    print(i, ch, end=\" \")", ["0 a 1 b", "1 a 2 b", "a b", "0 1"], 0],
  ["What does print({x: x * x for x in range(3)}) print?", ["{0: 0, 1: 1, 2: 4}", "[0, 1, 4]", "{0, 1, 4}", "{1: 1, 2: 4, 3: 9}"], 0],
  ["What does print(abs(-7)) print?", ["7", "-7", "0", "It raises an error"], 0],
  ["What does print(int(3.99)) print?", ["3", "4", "3.99", "It raises an error"], 0],
  ["What does print(str(5) + str(5)) print?", ["55", "10", "5 5", "It raises an error"], 0],
  ["What does print(f\"{2 + 3} apples\") print?", ["5 apples", "2 + 3 apples", "{2 + 3} apples", "23 apples"], 0],
  ["What does print(not True or True) print?", ["True", "False", "None", "It raises an error"], 0],
  ["What does print(3 > 2 > 1) print?", ["True", "False", "1", "It raises an error"], 0],
  ["What does print(None == False) print?", ["False", "True", "None", "It raises an error"], 0],
  ["What does a Python function return if it has no return statement?", ["None", "0", "An empty string", "It raises an error"], 0],
  ["What does this code print?\ndef f(*args):\n    return len(args)\nprint(f(1, 2, 3))", ["3", "1", "(1, 2, 3)", "It raises an error"], 0],
  ["What does this code print?\ndef f(**kwargs):\n    return kwargs\nprint(f(a=1))", ["{'a': 1}", "(1,)", "a=1", "It raises an error"], 0],
  ["What does this code print?\nx = 0\nwhile x < 3:\n    x += 1\nprint(x)", ["3", "2", "4", "0"], 0],
  ["What does this code print?\nclass A:\n    def hi(self):\n        return \"A\"\nclass B(A):\n    pass\nprint(B().hi())", ["A", "B", "None", "It raises an error"], 0],
  ["What does this code print?\nclass A:\n    def hi(self):\n        return \"A\"\nclass B(A):\n    def hi(self):\n        return \"B\"\nprint(B().hi())", ["B", "A", "AB", "It raises an error"], 0],
  ["Which statement imports only the sqrt function from the math module?", ["from math import sqrt", "import sqrt from math", "include math.sqrt", "using math.sqrt"], 0],
  ["After import math, what does print(math.sqrt(16)) print?", ["4.0", "4", "16", "2.0"], 0],
  ["Which keyword raises an exception on purpose?", ["raise", "throw", "except", "error"], 0],
  ["When does the finally block of a try / except / finally run?", ["Always — whether or not an exception happened", "Only when an exception happened", "Only when no exception happened", "Never, unless it is called"], 0],
  ["What is a generator function in Python?", ["A function that uses yield to produce values one at a time", "A function that creates classes", "A function that runs in parallel threads", "The built-in random number function"], 0],
  ["What does print(\"Hi\".center(6, \"*\")) print?", ["**Hi**", "Hi****", "****Hi", "*Hi*"], 0],
  ["What does print(list(map(int, [\"1\", \"2\"]))) print?", ["[1, 2]", "['1', '2']", "3", "It raises an error"], 0],
]);

const frontend = spread([
  ["What does console.log(typeof null) print?", ["object", "null", "undefined", "number"], 0],
  ["What does console.log(typeof []) print?", ["object", "array", "list", "undefined"], 0],
  ["Which check tells you whether a value is an array in JavaScript?", ["Array.isArray(value)", "typeof value === \"array\"", "value.isArray", "value instanceof List"], 0],
  ["What is the main difference between let and var?", ["let is block-scoped; var is function-scoped", "let can't be reassigned; var can", "var is block-scoped; let is function-scoped", "There is no difference"], 0],
  ["What does [1, 2, 3].includes(2) return?", ["true", "false", "1", "2"], 0],
  ["What does [1, 2, 3].reduce((sum, n) => sum + n, 0) return?", ["6", "[1, 2, 3]", "0", "\"123\""], 0],
  ["What does [3, 1, 2].find(n => n > 1) return?", ["3", "2", "[3, 2]", "true"], 0],
  ["What does [1, 2, 3].some(n => n > 2) return?", ["true", "false", "3", "[3]"], 0],
  ["What does \"a-b-c\".split(\"-\") return?", ["[\"a\", \"b\", \"c\"]", "\"abc\"", "[\"a-b-c\"]", "3"], 0],
  ["What does this code print?\nconst obj = { a: 1 };\nconst copy = { ...obj, b: 2 };\nconsole.log(copy);", ["{ a: 1, b: 2 }", "{ b: 2 }", "{ a: 1 }", "It throws an error"], 0],
  ["What does Object.keys({ x: 1, y: 2 }) return?", ["[\"x\", \"y\"]", "[1, 2]", "2", "{ x, y }"], 0],
  ["What does JSON.stringify({ a: 1 }) return?", ["The string '{\"a\":1}'", "An object", "undefined", "The number 1"], 0],
  ["What does console.log(0 || \"default\") print?", ["default", "0", "false", "undefined"], 0],
  ["What does console.log(0 ?? \"default\") print?", ["0", "default", "null", "undefined"], 0],
  ["What does console.log(1 + \"2\" - 1) print?", ["11", "2", "121", "NaN"], 0],
  ["What is a Promise in JavaScript?", ["An object for a value that will be ready later — or an error if it fails", "A function that always runs twice", "A kind of loop", "A CSS animation"], 0],
  ["What does Promise.all([p1, p2]) do?", ["Waits for all the promises and gives an array of their results, or rejects as soon as any one fails", "Runs only the first promise", "Gives only the fastest result", "Cancels both promises"], 0],
  ["In what order does this code print?\nconsole.log(\"A\");\nsetTimeout(() => console.log(\"B\"), 0);\nconsole.log(\"C\");", ["A C B", "A B C", "B A C", "C A B"], 0],
  ["What is a closure in JavaScript?", ["A function that keeps access to the variables of the place where it was created, even after that outer function has finished", "A function that closes the browser tab", "A way to end a loop early", "A private CSS class"], 0],
  ["In a form's onSubmit handler, what does event.preventDefault() do?", ["Stops the browser's default action, such as reloading the page", "Stops the event from reaching parent elements", "Clears the form fields", "Submits the form twice"], 0],
  ["What does event.stopPropagation() do?", ["Stops the event from bubbling up to parent elements", "Stops the page from reloading", "Removes the event listener", "Cancels every timer on the page"], 0],
  ["What does display: flex do to an element in CSS?", ["Lays out its children in a row or a column with flexible sizes", "Hides the element", "Fixes it on the screen while scrolling", "Makes its text bold"], 0],
  ["In a flex container with the default direction, which property centres the children horizontally?", ["justify-content: center", "align-items: center", "text-align: middle", "margin: center"], 0],
  ["Which CSS feature applies styles only when the screen is narrower than a certain width?", ["A media query, such as @media (max-width: 600px)", "A pseudo-class such as :hover", "The z-index property", "A CSS variable"], 0],
  ["In the CSS box model, what sits between an element's content and its border?", ["Padding", "Margin", "Outline", "Gap"], 0],
  ["Which CSS position value keeps an element in the same place on screen while the page scrolls?", ["fixed", "relative", "static", "absolute"], 0],
  ["What does the useMemo hook do in React?", ["Remembers the result of a calculation and recomputes it only when its dependencies change", "Stores state that triggers a re-render", "Fetches data from an API", "Creates a ref to a DOM element"], 0],
  ["What does the useCallback hook return?", ["The same function between renders, until one of its dependencies changes", "A promise", "The previous state", "A DOM element"], 0],
  ["What does wrapping a component in React.memo do?", ["Skips re-rendering it when its props haven't changed", "Saves its state in local storage", "Makes it render twice", "Turns it into a class component"], 0],
  ["Why shouldn't you change state directly, for example with state.items.push(x)?", ["React doesn't see the change, so the component may not re-render", "It throws an error in every browser", "It deletes the state", "It is slower to type"], 0],
  ["What is a controlled input in React?", ["An input whose value comes from state and is updated through onChange", "An input with the disabled attribute", "An input that is outside any form", "An input that only accepts numbers"], 0],
  ["What does \"lifting state up\" mean in React?", ["Moving shared state to the nearest common parent so several children can use it", "Storing state on a server", "Giving a component a higher z-index", "Calling setState in a loop"], 0],
  ["What is React's virtual DOM?", ["An in-memory copy of the UI that React compares against to make the fewest real DOM changes", "A second browser window", "A CSS framework", "A database for components"], 0],
  ["In React Router, which hook reads the :id part of a route such as /users/:id?", ["useParams", "useNavigate", "useLocation", "useState"], 0],
  ["In React Router v6, which hook moves to another page from code, for example after a form is saved?", ["useNavigate", "useParams", "useLink", "useRoute"], 0],
  ["What is the useReducer hook useful for?", ["Managing more complex state through actions and a reducer function", "Shrinking images", "Reducing the bundle size", "Removing elements from the DOM"], 0],
  ["What does this JSX render?\n<p>{[\"a\", \"b\"].length}</p>", ["2", "ab", "a,b", "Nothing"], 0],
  ["What does this JSX render when count is 0?\n{count && <p>You have messages</p>}", ["The number 0", "Nothing at all", "You have messages", "An error"], 0],
  ["Where should a secret API key be kept in a React project?", ["Not in the React app at all — on a server that calls the API for it", "In a .env file that is bundled with the app", "In localStorage", "In a hidden input"], 0],
  ["What does localStorage.setItem(\"theme\", \"dark\") do?", ["Saves the value in the browser so it is still there after a reload", "Saves it on the server", "Sets a cookie sent with every request", "Changes the page's CSS straight away"], 0],
  ["What does npm run build do in a Vite or Create React App project?", ["Creates an optimised production bundle of the app", "Starts the development server", "Installs the packages", "Runs the tests"], 0],
  ["What is the alt attribute of an <img> for?", ["Describing the image for screen readers and when it can't load", "Setting the image's size", "Adding a tooltip in every browser", "Linking the image to a page"], 0],
]);

const fullstack = spread([
  ["In an Express app, what does app.use(express.json()) do?", ["Parses JSON request bodies so they are available in req.body", "Sends every response as JSON", "Checks JSON files on disk", "Connects to MongoDB"], 0],
  ["Which Express call sends a JSON response?", ["res.json(data)", "res.sendJSON(data)", "req.json(data)", "res.writeJSON(data)"], 0],
  ["How do you set the status code and send a response in one line in Express?", ["res.status(201).json(data)", "res.code(201).send(data)", "req.status(201).json(data)", "res.send(data).status(201)"], 0],
  ["What does express.Router() let you do?", ["Group related routes in their own module and mount them on a path", "Start a second server", "Route traffic between servers", "Create database tables"], 0],
  ["In Mongoose, what is a schema?", ["The definition of a document's fields, their types and their rules", "A MongoDB server", "The result of a query", "A backup file"], 0],
  ["What does Model.findById(id) give in Mongoose when no document has that id?", ["null", "An empty array", "The number 0", "It always throws an error"], 0],
  ["By default, what does the _id field hold in a MongoDB document?", ["A unique ObjectId for that document", "Only the creation date", "The collection's name", "A number counting up from 1"], 0],
  ["Which MongoDB update operator changes one field without replacing the rest of the document?", ["$set", "$push", "$match", "$replace"], 0],
  ["What does $push do in a MongoDB update?", ["Adds a value to an array field", "Removes a field", "Increases a number by one", "Creates a new collection"], 0],
  ["What is a MongoDB aggregation pipeline?", ["A series of stages ($match, $group, $sort…) that transform documents step by step", "A way to copy a database", "A backup schedule", "A list of indexes"], 0],
  ["In the MERN stack, what do the four letters stand for?", ["MongoDB, Express, React, Node.js", "MySQL, Express, React, Next.js", "MongoDB, Ember, Redux, Node.js", "MariaDB, Express, Ruby, Nginx"], 0],
  ["In a MERN app, where does the React code run, and where does Express run?", ["React runs in the browser; Express runs on the Node.js server", "Both run in the browser", "Both run inside the database", "React runs on the server; Express runs in the browser"], 0],
  ["A React app on localhost:5173 calls an API on localhost:5000, and the browser blocks the response. What is the usual fix?", ["Allow the app's origin with CORS on the API", "Move the API to port 80", "Use var instead of const", "Turn off JavaScript in the browser"], 0],
  ["What does the cors package do in an Express app?", ["Adds the response headers that tell browsers which other origins may call the API", "Encrypts the database", "Compresses the responses", "Logs every request"], 0],
  ["Which status code fits a successful POST that created a new resource?", ["201 Created", "302 Found", "204 No Content", "404 Not Found"], 0],
  ["Which status code fits a request with invalid input, such as a missing required field?", ["400 Bad Request", "500 Internal Server Error", "404 Not Found", "301 Moved Permanently"], 0],
  ["What does 401 Unauthorized usually mean?", ["The request has no valid login — the user isn't authenticated", "The user is logged in but not allowed to do this", "The server crashed", "The page has moved"], 0],
  ["In an Express app, where is a JWT usually checked?", ["In an auth middleware that runs before the protected routes", "Only in the React code", "Inside the database", "In package.json"], 0],
  ["What does jwt.verify(token, secret) do?", ["Checks the token's signature and expiry, and returns its payload if it is valid", "Creates a new token", "Encrypts a password", "Deletes the token"], 0],
  ["Why are passwords stored as bcrypt hashes instead of plain text?", ["So a leaked database doesn't reveal the actual passwords", "Because hashes are shorter", "So users can be sent their password by email", "Because plain text is slower to read"], 0],
  ["What does async / await do in a Node.js route handler?", ["Lets you write asynchronous code, such as database calls, that reads from top to bottom", "Runs the code on several CPUs", "Blocks the whole server until it finishes", "Turns the route into a GET route"], 0],
  ["In Express 4, an async route handler throws an error that nothing catches. What happens?", ["The error never reaches the error middleware, so the request can hang or the process logs an unhandled rejection", "Express sends 200 OK anyway", "Express retries the route", "The server restarts cleanly"], 0],
  ["What is process.env in Node.js?", ["An object holding the environment variables, such as PORT or a database URL", "The list of running processes", "The Node.js version", "The current folder"], 0],
  ["What does the nodemon tool do during development?", ["Restarts the Node.js server automatically when files change", "Deploys the app", "Formats the code", "Runs the database"], 0],
  ["What does npm start run?", ["The command in the \"start\" script of package.json", "Always node index.js", "npm install", "The test suite"], 0],
  ["Which file lists a Node.js project's dependencies and scripts?", ["package.json", "node_modules", "index.html", ".gitignore"], 0],
  ["Why is node_modules usually listed in .gitignore?", ["It is very large and can be recreated from package.json", "It holds secret passwords", "Git can't store JavaScript", "It slows the server down"], 0],
  ["In REST, what is a resource?", ["A thing the API exposes, such as a user or an order, identified by a URL", "The server's CPU", "A JavaScript file", "A database password"], 0],
  ["Which URL follows REST conventions for fetching one user's orders?", ["GET /users/42/orders", "GET /getOrdersOfUser?id=42", "POST /users/orders/get/42", "GET /orders.php?user=42&do=list"], 0],
  ["What is a reverse proxy such as Nginx often used for in front of a Node.js app?", ["Handling HTTPS, serving static files and passing requests on to the app", "Writing React components", "Storing MongoDB data", "Running npm install"], 0],
  ["What does PM2 do for a Node.js app on a server?", ["Keeps it running, restarts it if it crashes and manages its logs", "Builds the React app", "Hosts the database", "Issues SSL certificates"], 0],
  ["What is the benefit of keeping settings such as database URLs in environment variables?", ["The same code can run with different settings in development and production, without secrets in the code", "It makes the app run faster", "It removes the need for testing", "It hides the source code from users"], 0],
  ["In SQL, what does ROLLBACK do inside a transaction?", ["Undoes every change made in the transaction", "Saves the changes for good", "Deletes the table", "Restarts the database"], 0],
]);

const datascience = spread([
  ["A DataFrame has 100 rows and 5 columns. What does df.shape return?", ["(100, 5)", "(5, 100)", "500", "[100, 5]"], 0],
  ["What does df.sort_values(\"price\", ascending=False) do?", ["Sorts the rows by price, highest first", "Sorts the columns alphabetically", "Removes the price column", "Sorts the rows by their index"], 0],
  ["In Pandas, which expression keeps only the rows where age is over 30?", ["df[df[\"age\"] > 30]", "df.filter(age > 30)", "df.where(\"age > 30\")", "df[\"age\" > 30]"], 0],
  ["What does df[\"col\"].unique() return?", ["The distinct values in the column", "The number of rows", "The column, sorted", "The most common value"], 0],
  ["What is the mean of 4, 8, 6 and 2?", ["5", "4", "6", "20"], 0],
  ["What does SELECT AVG(price) FROM products return?", ["The average price of all the products", "The highest price", "The number of products", "Every price, sorted"], 0],
  ["What is a pivot table used for?", ["Summarising data by grouping it into rows and columns, such as total sales by region and month", "Only drawing charts", "Deleting duplicate rows", "Encrypting a spreadsheet"], 0],
  ["Which chart best shows the relationship between two numeric variables?", ["Scatter plot", "Pie chart", "Bar chart of counts", "A table of text"], 0],
]);

module.exports = { aiml, python, frontend, fullstack, datascience };
