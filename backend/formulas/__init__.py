"""The formula engine: validated equations for every branch of physics, solved deterministically.

The language model may choose a chapter and read the given quantities; this package does every
calculation: it rearranges each equation symbolically (SymPy), checks units and dimensions, rejects
unphysical roots, chains equations from the knowns to the unknown, and checks the answer by
substituting it back.
"""
