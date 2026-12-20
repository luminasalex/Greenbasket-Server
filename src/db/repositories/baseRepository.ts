import {
  Collection,
  Filter,
  FindOptions,
  ObjectId,
  UpdateFilter,
  WithoutId,
} from 'mongodb';

/**
 * Base repository wrapping a typed native MongoDB Collection.
 * Provides shared CRUD operations; collection-specific repositories extend this.
 */
export abstract class BaseRepository<T> {
  protected readonly collection: Collection<T>;

  constructor(collection: Collection<T>) {
    this.collection = collection;
  }

  async create(data: WithoutId<T>): Promise<T & { _id: ObjectId }> {
    const result = await this.collection.insertOne(data);
    return { ...data, _id: result.insertedId } as T & { _id: ObjectId };
  }

  async findById(id: string | ObjectId): Promise<T | null> {
    const _id = typeof id === 'string' ? new ObjectId(id) : id;
    return this.collection.findOne({ _id } as Filter<T>);
  }

  async findOne(filter: Filter<T>): Promise<T | null> {
    return this.collection.findOne(filter);
  }

  async find(filter: Filter<T>, options?: FindOptions): Promise<T[]> {
    return this.collection.find(filter, options).toArray();
  }

  async findByIdAndUpdate(
    id: string | ObjectId,
    update: UpdateFilter<T>
  ): Promise<T | null> {
    const _id = typeof id === 'string' ? new ObjectId(id) : id;
    const result = await this.collection.findOneAndUpdate(
      { _id } as Filter<T>,
      { $set: update },
      { returnDocument: 'after' }
    );
    return result.value ?? null;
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
