import {
  Collection,
  Document,
  Filter,
  FindOptions,
  ObjectId,
  OptionalUnlessRequiredId,
  UpdateFilter,
  WithoutId,
  WithId,
} from 'mongodb';

/**
 * Base repository wrapping a typed native MongoDB Collection.
 * Provides shared CRUD operations; collection-specific repositories extend this.
 */
export abstract class BaseRepository<T extends Document> {
  protected readonly collection: Collection<T>;

  constructor(collection: Collection<T>) {
    this.collection = collection;
  }

  async create(data: WithoutId<T>): Promise<WithId<T>> {
    const result = await this.collection.insertOne(data as OptionalUnlessRequiredId<T>);
    return { ...data, _id: result.insertedId } as WithId<T>;
  }

  async findById(id: string | ObjectId): Promise<WithId<T> | null> {
    const _id = typeof id === 'string' ? new ObjectId(id) : id;
    return this.collection.findOne({ _id } as Filter<T>);
  }

  async findOne(filter: Filter<T>): Promise<WithId<T> | null> {
    return this.collection.findOne(filter);
  }

  async find(filter: Filter<T>, options?: FindOptions): Promise<WithId<T>[]> {
    return this.collection.find(filter, options).toArray();
  }

  async findByIdAndUpdate(
    id: string | ObjectId,
    update: UpdateFilter<T>
  ): Promise<WithId<T> | null> {
    const _id = typeof id === 'string' ? new ObjectId(id) : id;
    const result = await this.collection.findOneAndUpdate(
      { _id } as Filter<T>,
      { $set: update } as UpdateFilter<T>,
      { returnDocument: 'after' }
    );
    return result?.value ?? null;
  }

  async deleteById(id: string | ObjectId): Promise<boolean> {
    const _id = typeof id === 'string' ? new ObjectId(id) : id;
    const result = await this.collection.deleteOne({ _id } as Filter<T>);
    return result.deletedCount > 0;
  }

  async count(filter: Filter<T>): Promise<number> {
    return this.collection.countDocuments(filter);
  }
}
