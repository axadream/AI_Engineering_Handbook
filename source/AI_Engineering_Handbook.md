# AI Engineering Handbook

These are my AI engineering notes, with each idea proved by my own code. Read a card top down: the Rule, then the code, then try it yourself. Licensed under CC BY 4.0.

## C01 Learn Python for Beginners
#### C01-001 + depends on types; int()/str() convert
**Rule:** With plus we can join, add. TypeError is happening when the + is used between different value types.
**My working code:**
```py
print("test1" + "test2")
# test1test2
print(23 + 22)
# 45
print(int("250") + 75)
# 325
print("250" + str(75))
# 25075
print("test1" + 22)
# TypeError: can only concatenate str (not "int") to str
```
**Predict, then run:** What does print("250" + "75") print, and why?
**Common mistake / drill:** Writing "250" + 75 and expecting 325. Read the last line of the traceback first, then convert one side with int() or str().
**Self-test:** Make print("10" + 5) print 15, then make it print 105.
_Confirmed 2026-12-09 · C01 · Concept: Variables, types and expressions · Docs: Python Tutorial, An Informal Introduction to Python; built-in int, float, str · Last quizzed: never_

#### C01-002 int, bool and str: quotes decide the type
**Rule:** True is a boolean value, while "True" is just a string.
**My working code:**
```py
player_health = 100
player_has_magic = True

# don't touch below this line
print("player_health is a/an", type(player_health).__name__)
print("player_has_magic is a/an", type(player_has_magic).__name__)

# output:
# player_health is a/an int
# player_has_magic is a/an bool
```
**Predict, then run:** What type does `type("100").__name__` report, and what about `type(100).__name__`?
**Common mistake / drill:** Putting quotes around a number or around True/False, which turns it into a str.
**Self-test:** Make `x = "False"` a real bool and prove it with `print(type(x).__name__)`.
_Confirmed 2026-12-10 · C01 · Concept: Variables, types and expressions · Docs: Python Tutorial, Built-in Types (Library Reference) · Last quizzed: never_

#### C01-003 Math with strings
**Rule:** + joins two strings and adds two integers; str() converts a value into a string.
**My working code:**
```py
sentence_start = "You have "
sentence_end = " health"

player1_health = 1200
player2_health = "1100"

print(sentence_start + str(player1_health) + sentence_end)
print(sentence_start + player2_health + sentence_end)

# output:
# You have 1200 health
# You have 1100 health
```
**Predict, then run:** What does "5" + "5" give, and what does 5 + 5 give?
**Common mistake / drill:** Adding an int to a string raises TypeError: can only concatenate str (not "int") to str. Fix it with str().
**Self-test:** Without running it, say what print("Level " + 3) does and how to fix it.
_Confirmed 2026-12-13 · C01 · Concept: Variables, types and expressions · Docs: Python docs, built-in functions, str · Last quizzed: never_

#### C01-004 return gives a value back, print only shows it
**Rule:** The return keyword gives a value back from the function, while print only prints the value out.
**My working code:**
```py
def f(a, b):
    print(a + b)

x = f(2, 3)
print(x)

# output:
# 5
# None
```
**Predict, then run:** What does `x` hold after `x = f(2, 3)` when `f` only prints `a + b` and has no return?
**Common mistake / drill:** Using print inside a function and expecting to use the result later. The call gives back None, so the value is lost.
**Self-test:** Take a function that builds a title string and prints it. Change it so the caller can store the title in a variable and print it later.
_Confirmed 2026-12-17 · C01 · Concept: Functions and scope · Docs: Python Tutorial, More Control Flow Tools, Defining Functions · Last quizzed: never_

#### C01-005 NameError vs TypeError; define a function before calling it
**Rule:** NameError appears when Python detects an issue with a name (here: main was called before it was defined), while TypeError appears when a value of the wrong type is used.
**My working code:**
```py
main()

def main():
    print("Fantasy Quest is booting up...")
    print("Game is running!")

# output:
# Traceback (most recent call last):
#   File "<string>", line 1, in <module>
# NameError: name 'main' is not defined. Did you mean: 'min'?
```
**Predict, then run:** What happens if the `main()` call is moved below the `def`, and why?
**Common mistake / drill:** Calling a function above its `def`. Python reads top to bottom, so the name doesn't exist yet. Read the last line of the traceback first.
**Self-test:** Write one line that raises a NameError and one that raises a TypeError, and say in one sentence what differs.
_Confirmed 2026-12-19 · C01 · Concept: Errors and debugging · Docs: Python Tutorial, Errors and Exceptions · Last quizzed: never_

#### C01-006 Multiple return values come back as one tuple
**Rule:** A tuple is a data type that accepts a number of values separated by commas. Putting multiple values together is called packing, and unpacking means having the same number of variables on the left side as values on the right side.
**My working code:**
```py
def become_warrior(full_name, power):
    title = f"{full_name} the warrior"
    new_power = power + 1
    return title, new_power

r = become_warrior("Aang", 100)
print(r)
print(type(r))

# output:
# ('Aang the warrior', 101)
# <class 'tuple'>
```
**Predict, then run:** What does `a, b = become_warrior("Aang", 100)` store in `a` and in `b`?
**Common mistake / drill:** Thinking the function returns two separate variables. It returns one tuple, and unpacking splits it. The count on the left must match the count of values.
**Self-test:** Write a function `min_max(a, b)` that returns the smaller and the larger number, and unpack both results into two names.
_Confirmed 2026-12-22 · C01 · Concept: Functions and scope · Docs: Python Tutorial, Data Structures (Tuples and Sequences) · Last quizzed: never_

#### C01-007 Default values fill in omitted arguments
**Rule:** In case there is no given argument when the function is called, it will use the default one defined in the function.
**My working code:**
```py
def get_punched(health, armor=0):
    damage = 50 - armor
    new_health = health - damage
    return new_health

print(get_punched(400, 5))
print(get_punched(400))

# output:
# 355
# 350
#
# with `armor=0` removed, get_punched(400) fails:
# TypeError: get_punched() missing 1 required positional argument: 'armor'
```
**Predict, then run:** What does `get_punched(300)` return, and what does `get_punched(300, 3)` return?
**Common mistake / drill:** Removing the default and still calling the function with fewer arguments. Python then raises a TypeError naming the missing parameter.
**Self-test:** Write `heal(health, amount=10)` that returns the new health, and call it once with and once without the second argument.
_Confirmed 2026-12-23 · C01 · Concept: Functions and scope · Docs: Python Tutorial, Defining Functions (Default Argument Values) · Last quizzed: never_

#### C01-008 Scope: parameters exist only inside the function
**Rule:** The parameters modifier and level exist only inside the function, and they cannot be used outside the function's scope.
**My working code:**
```py
def get_max_health(modifier, level):
    return modifier * level


my_modifier = 5
my_level = 10

max_health = get_max_health(modifier, level)

# output:
# Traceback (most recent call last):
#   File "<string>", line 10, in <module>
# NameError: name 'modifier' is not defined. Did you mean: 'my_modifier'?
#
# fixed with get_max_health(my_modifier, my_level):
# max_health is: 50
```
**Predict, then run:** What does `print(modifier)` do on a line after the function call, and why?
**Common mistake / drill:** Using a function's parameter names outside the function. Outside, only the names defined there exist, so pass those in as arguments.
**Self-test:** Write a function with one parameter `x`, call it, and then try to print `x` on the next line. Say what happens and why.
_Confirmed 2026-12-26 · C01 · Concept: Functions and scope · Docs: Python Tutorial, Python Scopes and Namespaces · Last quizzed: never_

#### C01-009 Read a stack trace; check the line above the reported one
**Rule:** When a trace points at line N, I should check at least one line above.
**My working code:**
```py
def create_stats_message(strength, wisdom, dexterity):
    total = strength + wisdom + dexterity
    msg = f"You have {strength} strength, {wisdom} wisdom, and {dexterity} dexterity for a total of {total} stats."
    return msg

# output of the broken version (line 2 indented 6 spaces, line 3 missing closing quote):
# File "main.py", line 3
#     msg = f"You have {strength} strength, ...
# SyntaxError: unindent does not match any outer indentation level
#
# output of the fixed version:
# 5 passed in 0.01s
```
**Predict, then run:** If line 2 has an extra space of indentation, which line number does the trace report, and why can that differ from the real cause?
**Common mistake / drill:** Fixing only the line the trace names. The cause can sit on an earlier line, so check the line above too.
**Self-test:** Indent one line of a small function by 3 spaces instead of 4, run it, and say which line the trace names and which line you actually changed.
_Confirmed 2026-12-30 · C01 · Concept: Errors and debugging · Docs: Python Tutorial, Errors and Exceptions · Last quizzed: never_

<!-- END:C01 -->

## C02 Learn Object Oriented Programming
<!-- END:C02 -->

## How this handbook works
Only what I proved myself and my mentor confirmed goes in.

**Card format:** Rule · My working code · Predict, then run · Common mistake / drill · Self-test · footer.
A missed quiz answer sets a card to `needs review` until I pass it again.

**How to use:** daily recall (one card, 10 min) · weekly rewrite from memory (one card, 20 min) · spaced repeat after 1 day, 1 week, 1 month.
